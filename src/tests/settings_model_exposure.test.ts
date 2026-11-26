import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentDataPolicyService, getAgentDataPolicies } from '../security/agent_data_policy';
import { guardedImageRequest } from '../security/guarded_image_request';
import { applyAgentSettings, DEFAULT_AGENT_SETTINGS, getSettingsCache } from '../main/settings';
import type { ProfileContext } from '../profiles/schemas';
import type { SettingsState } from '../ui/SettingsPanel';

vi.mock('electron', () => ({ app: { isReady: () => false }, safeStorage: {} }));

const profile = (id: string, partition = `persist:${id}`): ProfileContext =>
  ({ id, partition, name: id, status: 'active', isDefault: false });

const baseline = (): SettingsState => ({ ...DEFAULT_AGENT_SETTINGS, models: { ...DEFAULT_AGENT_SETTINGS.models } });

beforeEach(async () => { await applyAgentSettings(baseline()); });

describe('global model configuration invalidates scoped image evaluations', () => {
  it.each<[string, Partial<SettingsState>]>([
    ['provider', { provider: 'anthropic' }],
    ['endpoint', { ollamaUrl: 'https://new-endpoint.example' }],
    ['embedded routing', { useEmbeddedModels: true }],
    ['Ollama credential', { apiKey: 'synthetic-key' }],
    ['Anthropic credential', { anthropicApiKey: 'synthetic-key' }],
    ['Gemini credential', { geminiApiKey: 'synthetic-key' }],
    ...(['controller', 'perception', 'action', 'planning'] as const).map((role): [string, Partial<SettingsState>] =>
      [`${role} model`, { models: { ...baseline().models, [role]: 'new-model' } }]),
  ])('invalidates every partition on %s change without changing saved consent', async (_label, update) => {
    const policies = getAgentDataPolicies();
    const contexts = [profile('one'), profile('two'), profile('one', 'private:one'), profile('denied')];
    const originals = await Promise.all(contexts.map((context, i) => policies.set(context, i !== 3)));
    const listeners = contexts.map(context => {
      const listener = vi.fn();
      return { listener, stop: policies.subscribe(context, listener) };
    });
    try {
      const pending = applyAgentSettings({ ...getSettingsCache(), ...update } as SettingsState);
      // Invalidation must happen before asynchronous persistence/restart completes.
      contexts.forEach((context, i) => {
        expect(policies.current(context).revision).not.toBe(originals[i].revision);
        expect(policies.current(context).allowRemoteScreenshots).toBe(i !== 3);
        expect(listeners[i].listener).toHaveBeenCalledTimes(1);
      });
      await pending;
    } finally { listeners.forEach(({ stop }) => stop()); }
  });

  it('does not invalidate for unrelated language/UI changes or an identical configuration', async () => {
    const policies = getAgentDataPolicies();
    const context = profile('unchanged');
    const original = await policies.set(context, true);
    const listener = vi.fn();
    const stop = policies.subscribe(context, listener);
    try {
      await applyAgentSettings({ ...getSettingsCache() });
      await applyAgentSettings({ ...getSettingsCache(), language: 'pt-BR', simulateHuman: false });
      expect(policies.current(context)).toEqual(original);
      expect(listener).not.toHaveBeenCalled();
    } finally { stop(); }
  });

  it('aborts a stalled assessment from another profile and blocks another dispatch under its old grant', async () => {
    const policies = getAgentDataPolicies();
    const context = profile('running-in-another-window');
    const grant = await policies.set(context, true);
    const owner = new AbortController();
    const stop = policies.subscribe(context, () => owner.abort());
    let child: AbortSignal | undefined;
    let started!: () => void;
    const dispatched = new Promise<void>(resolve => { started = resolve; });
    const request = vi.fn(async (signal: AbortSignal) => {
      child = signal;
      started();
      return new Promise<never>(() => {});
    });
    const isCurrent = async () => policies.current(context).revision === grant.revision;
    const result = guardedImageRequest({ signal: owner.signal, isCurrent, request, timeoutMs: 5000 });
    const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
    try {
      await dispatched;
      await applyAgentSettings({ ...getSettingsCache(), ollamaUrl: 'https://changed.example' });
      await rejected;
      expect(child?.aborted).toBe(true);
      await expect(guardedImageRequest({ signal: new AbortController().signal, isCurrent, request, timeoutMs: 5000 }))
        .rejects.toMatchObject({ name: 'AbortError' });
      expect(request).toHaveBeenCalledTimes(1);
      expect(policies.current(context).allowRemoteScreenshots).toBe(true);
    } finally { stop(); }
  });

  it('discards an old successful response even when transport ignores cancellation', async () => {
    const policies = getAgentDataPolicies();
    const context = profile('late-result');
    const grant = await policies.set(context, true);
    await expect(guardedImageRequest({ signal: new AbortController().signal,
      isCurrent: async () => policies.current(context).revision === grant.revision,
      request: async () => {
        await applyAgentSettings({ ...getSettingsCache(), models: { ...getSettingsCache().models, controller: 'changed' } });
        return { complete: true };
      }, timeoutMs: 5000 })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('does not persist consent or grant denied contexts during global invalidation', async () => {
    const write = vi.fn(async () => {});
    const policies = new AgentDataPolicyService({ openStore: async () => ({ read: async () => null, write }) } as any);
    const context = profile('persisted');
    await policies.set(context, true);
    write.mockClear();
    policies.invalidateModelConfiguration();
    expect(write).not.toHaveBeenCalled();
    expect(policies.current(context).allowRemoteScreenshots).toBe(true);
    expect((await policies.get(profile('never-loaded'))).allowRemoteScreenshots).toBe(false);
  });
});

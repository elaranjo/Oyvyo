import { describe, expect, it } from 'vitest';
import { rendererSettingsJson } from '../ui/settings_storage';
import type { SettingsState } from '../ui/SettingsPanel';
import { isValidOllamaEndpoint } from '../security/ollama_endpoint';

const settings = { provider: 'ollama', ollamaUrl: 'http://localhost:11434', models: { controller: 'm', perception: 'm', action: 'm', planning: 'm' },
  simulateHuman: true, aiControlEnabled: false, apiKey: 'NEW_OLLAMA', anthropicApiKey: 'NEW_ANTHROPIC', geminiApiKey: 'NEW_GEMINI', openaiApiKey: 'NEW_OPENAI' } as SettingsState;

describe('renderer settings credential migration', () => {
  it('never adds newly entered provider keys to renderer storage', () => {
    const stored = JSON.parse(rendererSettingsJson(settings, null));
    for (const field of ['apiKey', 'anthropicApiKey', 'geminiApiKey', 'openaiApiKey']) expect(stored).not.toHaveProperty(field);
    expect(stored.ollamaUrl).toBe(settings.ollamaUrl);
  });
  it('preserves existing legacy values without replacing them with new values', () => {
    const previous = JSON.stringify({ apiKey: 'OLD_ONLY_COPY', anthropicApiKey: 'OLD_ANTHROPIC' });
    const stored = JSON.parse(rendererSettingsJson(settings, previous));
    expect(stored.apiKey).toBe('OLD_ONLY_COPY'); expect(stored.anthropicApiKey).toBe('OLD_ANTHROPIC');
    expect(stored).not.toHaveProperty('geminiApiKey'); expect(stored).not.toHaveProperty('openaiApiKey');
  });
  it('removes only legacy copies matching a verified protected value', () => {
    const previous = JSON.stringify({ apiKey: 'SAME', anthropicApiKey: 'DIFFERENT', openaiApiKey: 'UNVERIFIED' });
    const stored = JSON.parse(rendererSettingsJson(settings, previous, {
      settings: { apiKey: 'SAME', anthropicApiKey: 'NEW', openaiApiKey: 'UNVERIFIED' }, fields: ['apiKey', 'anthropicApiKey'],
    }));
    expect(stored).not.toHaveProperty('apiKey');
    expect(stored.anthropicApiKey).toBe('DIFFERENT');
    expect(stored.openaiApiKey).toBe('UNVERIFIED');
  });
  it('removes a confirmed explicitly cleared legacy copy only if it has not changed', () => {
    const proof = { settings: {}, fields: [], cleared: { openaiApiKey: 'OLD_KEY' } };
    expect(JSON.parse(rendererSettingsJson(settings, JSON.stringify({ openaiApiKey: 'OLD_KEY' }), proof))).not.toHaveProperty('openaiApiKey');
    expect(JSON.parse(rendererSettingsJson(settings, JSON.stringify({ openaiApiKey: 'NEWER_KEY' }), proof)).openaiApiKey).toBe('NEWER_KEY');
  });
  it.each(['http://user:secret@localhost:11434', 'https://example.test/api?token=secret', 'https://example.test/#secret'])
  ('does not persist a newly entered unsafe endpoint: %s', endpoint => {
    expect(isValidOllamaEndpoint(endpoint)).toBe(false);
    const stored = JSON.parse(rendererSettingsJson({ ...settings, ollamaUrl: endpoint }, JSON.stringify({ ollamaUrl: 'http://localhost:11434' })));
    expect(stored.ollamaUrl).toBe('http://localhost:11434'); expect(JSON.stringify(stored)).not.toContain('secret');
    expect(JSON.parse(rendererSettingsJson({ ...settings, ollamaUrl: endpoint }, null))).not.toHaveProperty('ollamaUrl');
  });
  it('retains an existing legacy endpoint until separately migrated', () => {
    const legacy = 'http://user:secret@localhost:11434';
    expect(JSON.parse(rendererSettingsJson({ ...settings, ollamaUrl: legacy }, JSON.stringify({ ollamaUrl: legacy }))).ollamaUrl).toBe(legacy);
    expect(JSON.parse(rendererSettingsJson(settings, JSON.stringify({ ollamaUrl: legacy }))).ollamaUrl).toBe(legacy);
  });
  it.each(['', 'http://localhost:11434', 'http://[::1]:11434/api', 'https://ollama.com/api'])('accepts the supported endpoint %s', endpoint => {
    expect(isValidOllamaEndpoint(endpoint)).toBe(true);
  });
});

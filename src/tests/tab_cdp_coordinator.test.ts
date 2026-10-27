import { describe, expect, it } from 'vitest';
import { TabCdpCoordinator } from '../main/tab_cdp_coordinator';

describe('TabCdpCoordinator', () => {
  it('detaches the previous target before attaching the next one', async () => {
    const calls: string[] = [];
    const adapter = {
      getCurrentTabId: () => 'tab-old',
      detachFromTab: async (tabId: string) => { calls.push(`detach:${tabId}`); },
      attachToTab: async (tabId: string) => { calls.push(`attach:${tabId}`); return { tabId }; },
    };
    const coordinator = new TabCdpCoordinator();
    await expect(coordinator.retarget(adapter, { tabId: 'tab-new' })).resolves.toMatchObject({ success: true, tabId: 'tab-new' });
    expect(calls).toEqual(['detach:tab-old', 'attach:tab-new']);
  });

  it('serializes close/retarget races and rejects an attach failure', async () => {
    const adapter = {
      attachToTab: async () => false,
      detachFromTab: async () => undefined,
    };
    const coordinator = new TabCdpCoordinator();
    const result = await coordinator.retarget(adapter, { tabId: 'tab-1' });
    expect(result).toMatchObject({ success: false, error: 'CDP_ATTACH_FAILED' });
    await coordinator.detach(adapter, 'tab-1');
    expect(coordinator.getGeneration()).toBe(2);
  });

  it('detaches immediately when a closing target has a pending CDP attach', async () => {
    const calls: string[] = [];
    let resolveAttach!: (value: { tabId: string }) => void;
    let signalAttachStarted!: () => void;
    const attachStarted = new Promise<void>((resolve) => { signalAttachStarted = resolve; });
    const attachPending = new Promise<{ tabId: string }>((resolve) => { resolveAttach = resolve; });
    const adapter = {
      attachToTab: (tabId: string) => {
        calls.push(`attach:${tabId}`);
        signalAttachStarted();
        return attachPending;
      },
      detachFromTab: async (tabId: string) => { calls.push(`detach:${tabId}`); },
    };
    const coordinator = new TabCdpCoordinator();
    const retarget = coordinator.retarget(adapter, { tabId: 'private-tab' });
    await attachStarted;

    await expect(coordinator.detach(adapter, 'private-tab')).resolves.toBeUndefined();
    expect(calls).toEqual(['attach:private-tab', 'detach:private-tab']);

    resolveAttach({ tabId: 'private-tab' });
    await expect(retarget).resolves.toMatchObject({ success: false, error: 'STALE_RETARGET' });
    expect(calls).toEqual(['attach:private-tab', 'detach:private-tab', 'detach:private-tab']);
  });
});

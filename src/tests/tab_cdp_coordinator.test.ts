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

  it('keeps a running task attached to its source tab and retargets only after release', async () => {
    const calls: string[] = [];
    let currentTabId = 'task-tab';
    const adapter = {
      getCurrentTabId: () => currentTabId,
      detachFromTab: async (tabId: string) => { calls.push(`detach:${tabId}`); if (currentTabId === tabId) currentTabId = ''; },
      attachToTab: async (tabId: string) => { calls.push(`attach:${tabId}`); currentTabId = tabId; return { tabId }; },
    };
    const coordinator = new TabCdpCoordinator();
    expect(coordinator.pin('task-tab')).toBe(true);

    await expect(coordinator.retarget(adapter, { tabId: 'other-tab' })).resolves.toMatchObject({ success: true, tabId: 'task-tab' });
    await coordinator.detach(adapter, 'unrelated-tab');
    expect(currentTabId).toBe('task-tab');
    expect(calls).toEqual([]);

    await expect(coordinator.release(adapter, 'task-tab')).resolves.toMatchObject({ success: true, tabId: 'other-tab' });
    expect(currentTabId).toBe('other-tab');
    expect(calls).toEqual(['detach:task-tab', 'attach:other-tab']);
  });

  it('does not let a second task pin a different target and clears a pin when its tab closes', async () => {
    const calls: string[] = [];
    let currentTabId = 'task-tab';
    const adapter = {
      getCurrentTabId: () => currentTabId,
      detachFromTab: async (tabId: string) => { calls.push(`detach:${tabId}`); if (currentTabId === tabId) currentTabId = ''; },
      attachToTab: async (tabId: string) => { calls.push(`attach:${tabId}`); currentTabId = tabId; return { tabId }; },
    };
    const coordinator = new TabCdpCoordinator();
    expect(coordinator.pin('task-tab')).toBe(true);
    expect(coordinator.pin('other-tab')).toBe(false);
    await coordinator.detach(adapter, 'task-tab');
    await expect(coordinator.retarget(adapter, { tabId: 'other-tab' })).resolves.toMatchObject({ success: true, tabId: 'other-tab' });
    expect(calls).toEqual(['detach:task-tab', 'attach:other-tab']);
  });

  it('moves the task pin only for an explicit task tab transition', async () => {
    const calls: string[] = []; let currentTabId = 'source';
    const adapter = {
      getCurrentTabId: () => currentTabId,
      detachFromTab: async (tabId: string) => { calls.push(`detach:${tabId}`); },
      attachToTab: async (tabId: string) => { calls.push(`attach:${tabId}`); currentTabId = tabId; return { tabId }; },
    };
    const coordinator = new TabCdpCoordinator();
    expect(coordinator.pin('source')).toBe(true);
    expect(await coordinator.transfer(adapter, 'source', { tabId: 'task-created-tab' })).toBe(true);
    expect(currentTabId).toBe('task-created-tab');
    await coordinator.retarget(adapter, { tabId: 'user-selected-tab' });
    expect(currentTabId).toBe('task-created-tab');
    await coordinator.release(adapter, 'task-created-tab');
    expect(currentTabId).toBe('user-selected-tab');
    expect(calls).toEqual(['detach:source', 'attach:task-created-tab', 'detach:task-created-tab', 'attach:user-selected-tab']);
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

  it('does not return debugger exception details to callers', async () => {
    const secret = 'SYNTHETIC_CDP_TOKEN_1502';
    const adapter = { attachToTab: async () => { throw new Error(`debugger target included ${secret}`); } };
    const coordinator = new TabCdpCoordinator();
    const result = await coordinator.retarget(adapter, { tabId: 'tab-1' });
    expect(result).toMatchObject({ success: false, error: 'CDP_ATTACH_FAILED' });
    expect(JSON.stringify(result)).not.toContain(secret);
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

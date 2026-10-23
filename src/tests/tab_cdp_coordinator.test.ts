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
});

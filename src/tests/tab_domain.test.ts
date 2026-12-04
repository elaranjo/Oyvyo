import { describe, expect, it } from 'vitest';
import { TabDomain, validateActivationMode, validateGroupColor, validateGroupMetadata, validateTabMetadata, validateWindowCollection } from '../main/tab_domain';

function domain() {
  const clock = { value: 1_700_000_000_000 };
  const tabs = new TabDomain({ now: () => clock.value });
  tabs.registerWindow({ id: 'window-a', profileId: 'profile-a', partition: 'persist:profile-a' });
  tabs.registerWindow({ id: 'window-b', profileId: 'profile-a', partition: 'persist:profile-a' });
  tabs.upsertTab({ id: 'tab-1', windowId: 'window-a', profileId: 'profile-a', partition: 'persist:profile-a', url: 'https://example.com/one', title: 'One' });
  tabs.upsertTab({ id: 'tab-2', windowId: 'window-a', profileId: 'profile-a', partition: 'persist:profile-a', url: 'https://example.com/two', title: 'Two' });
  tabs.upsertTab({ id: 'tab-3', windowId: 'window-a', profileId: 'profile-a', partition: 'persist:profile-a', url: 'https://example.com/three', title: 'Three' });
  return { tabs, clock };
}

describe('TabDomain', () => {
  it('exposes stable validators for activation, group, tab and window contracts', () => {
    expect(validateActivationMode('background')).toBe(true);
    expect(validateActivationMode('foreground')).toBe(true);
    expect(validateActivationMode('modal')).toBe(false);
    expect(validateGroupColor('blue')).toBe(true);
    expect(validateGroupColor('not-a-color')).toBe(false);
    expect(() => validateTabMetadata({})).toThrowError(/Tab id/);
    expect(() => validateWindowCollection({ id: 'window', profileId: 'profile', partition: 'persist:profile', orderedTabIds: ['a', 'a'], mruTabIds: [], groupIds: [], activeTabId: null, revision: 1, closingPolicy: 'new-tab' })).toThrow();
    expect(() => validateGroupMetadata({ id: 'g', windowId: 'w', name: '', color: 'blue', collapsed: false, orderedMemberIds: [] })).toThrow();
  });
  it('keeps window ownership, active selection and pinned boundary valid', () => {
    const { tabs } = domain();
    expect(tabs.setPinned('tab-2', true).success).toBe(true);
    const snapshot = tabs.snapshot();
    expect(snapshot.windows[0].orderedTabIds.slice(0, 1)).toEqual(['tab-2']);
    expect(snapshot.windows[0].tabs.find((tab) => tab.id === 'tab-2')?.pinned).toBe(true);
    expect(tabs.upsertTab({
      id: 'tab-invalid', windowId: 'window-a', profileId: 'profile-b', partition: 'persist:profile-b', url: 'https://evil.example', title: 'Invalid',
    }).success).toBe(false);
  });

  it('rejects stale revisions without changing the collection', () => {
    const { tabs } = domain();
    const window = tabs.getWindow('window-a')!;
    const before = tabs.snapshot();
    expect(tabs.activateTab('tab-2', window.revision).success).toBe(true);
    expect(tabs.reorderTabs('window-a', ['tab-3', 'tab-2', 'tab-1'], window.revision).success).toBe(false);
    const after = tabs.snapshot();
    expect(after.windows[0].orderedTabIds).toEqual(before.windows[0].orderedTabIds);
    expect(after.windows[0].activeTabId).toBe('tab-2');
  });

  it('returns stable error categories without echoing caller supplied identifiers', () => {
    const { tabs } = domain();
    const marker = 'SYNTHETIC_PRIVATE_TAB_ID_8472';
    expect(tabs.duplicateTab('tab-1', marker).success).toBe(true);
    const failed = tabs.duplicateTab('tab-1', marker);
    expect(failed).toMatchObject({ success: false, error: { code: 'INVALID_ARGUMENT' } });
    expect(JSON.stringify(failed)).not.toContain(marker);
    expect(failed.error?.message).toBe('The tab command contains invalid data.');
  });

  it('creates groups, prevents pinned membership and removes empty groups', () => {
    const { tabs } = domain();
    expect(tabs.createGroup('window-a', 'group-1', 'Research', 'blue').success).toBe(true);
    expect(tabs.moveTabToGroup('tab-1', 'group-1').success).toBe(true);
    expect(tabs.setPinned('tab-2', true).success).toBe(true);
    expect(tabs.moveTabToGroup('tab-2', 'group-1').success).toBe(false);
    expect(tabs.moveTabToGroup('tab-1', null).success).toBe(true);
    expect(tabs.getGroup('group-1')).toBeUndefined();
  });

  it('rejects stale media events and resets audio on navigation', () => {
    const { tabs } = domain();
    expect(tabs.applyMediaEvent('tab-1', { documentGeneration: 0, revision: 4, audible: true }).success).toBe(true);
    expect(tabs.applyMediaEvent('tab-1', { documentGeneration: 0, revision: 2, audible: false }).value?.audible).toBe(true);
    expect(tabs.markNavigation('tab-1').value).toMatchObject({ audible: false, documentGeneration: 1 });
    expect(tabs.setMuted('tab-1', true).value?.muted).toBe(true);
  });

  it('restores media state without manufacturing a revision after native mute failure', () => {
    const { tabs } = domain();
    const before = tabs.getTab('tab-1')!;
    const windowRevision = tabs.getWindow('window-a')!.revision;
    expect(tabs.setMuted('tab-1', true).success).toBe(true);
    expect(tabs.restoreMediaState('tab-1', {
      documentGeneration: before.documentGeneration,
      revision: before.mediaRevision,
      audible: before.audible,
      muted: before.muted,
    }, windowRevision).success).toBe(true);
    expect(tabs.getTab('tab-1')).toMatchObject({ muted: false, mediaRevision: before.mediaRevision });
    expect(tabs.getWindow('window-a')?.revision).toBe(windowRevision);
  });

  it('duplicates independently, ranks search results and sanitizes persistence', () => {
    const { tabs } = domain();
    expect(tabs.duplicateTab('tab-1', 'tab-copy').success).toBe(true);
    expect(tabs.search('example.com', 'profile-a').map((entry) => entry.tabId)).toContain('tab-copy');
    tabs.registerWindow({ id: 'private-window', profileId: 'profile-a', partition: 'private:profile-a' });
    tabs.upsertTab({ id: 'private-tab', windowId: 'private-window', profileId: 'profile-a', partition: 'private:profile-a', url: 'https://private.example', title: 'Private' });
    expect(tabs.search('private')).toHaveLength(0);
    expect(tabs.serialize().windows.some((window) => window.id === 'private-window')).toBe(false);
  });

  it('scopes local tab search by both profile and partition before ranking', () => {
    const { tabs } = domain();
    tabs.registerWindow({ id: 'window-profile-b', profileId: 'profile-b', partition: 'persist:profile-b' });
    tabs.upsertTab({
      id: 'tab-profile-b',
      windowId: 'window-profile-b',
      profileId: 'profile-b',
      partition: 'persist:profile-b',
      url: 'https://private-search-marker.example',
      title: 'Private search marker',
    });

    const profileAResults = tabs.search('private search marker', 'profile-a', 50, 'persist:profile-a');
    const profileBResults = tabs.search('private search marker', 'profile-b', 50, 'persist:profile-b');

    expect(profileAResults.some((result) => result.tabId === 'tab-profile-b')).toBe(false);
    expect(profileAResults.some((result) => result.title.includes('Private search marker'))).toBe(false);
    expect(profileBResults.map((result) => result.tabId)).toContain('tab-profile-b');
  });

  it('closes only eligible batch targets and keeps a deterministic active tab', () => {
    const { tabs } = domain();
    expect(tabs.setPinned('tab-1', true).success).toBe(true);
    const result = tabs.closeMany(['tab-1', 'tab-2', 'tab-3']);
    expect(result.success).toBe(true);
    expect(result.value?.skipped).toEqual(['tab-1']);
    expect(tabs.getWindow('window-a')?.activeTabId).toBe('tab-1');
    expect(tabs.getTab('tab-2')).toBeUndefined();
    expect(tabs.getTab('tab-3')).toBeUndefined();
  });

  it('delegates the empty-window decision to an explicit closing policy', () => {
    const { tabs } = domain();
    expect(tabs.setClosingPolicy('window-a', 'close-window').success).toBe(true);
    expect(tabs.removeTab('tab-1').success).toBe(true);
    expect(tabs.removeTab('tab-2').success).toBe(true);
    expect(tabs.removeTab('tab-3').success).toBe(true);
    expect(tabs.getWindow('window-a')?.activeTabId).toBeNull();
    expect(tabs.getWindow('window-a')?.closingPolicy).toBe('close-window');
  });

  it('moves a tab only within the same profile and partition', () => {
    const { tabs } = domain();
    expect(tabs.transferTab('tab-1', 'window-b').success).toBe(true);
    expect(tabs.getTab('tab-1')?.windowId).toBe('window-b');
    const staleRevision = tabs.getWindow('window-b')!.revision;
    expect(tabs.transferTab('tab-1', 'window-a', staleRevision - 1).success).toBe(false);
  });

  it('keeps group member order authoritative while the presentation may collapse it', () => {
    const { tabs } = domain();
    tabs.createGroup('window-a', 'group-order', 'Order', 'purple');
    tabs.moveTabToGroup('tab-1', 'group-order');
    tabs.moveTabToGroup('tab-2', 'group-order');
    expect(tabs.getGroup('group-order')?.orderedMemberIds).toEqual(['tab-1', 'tab-2']);
    expect(tabs.updateGroup('group-order', { collapsed: true }).success).toBe(true);
    expect(tabs.getGroup('group-order')?.orderedMemberIds).toEqual(['tab-1', 'tab-2']);
  });

  it('rolls back a failed cross-window transfer without changing ownership', () => {
    const { tabs } = domain();
    tabs.registerWindow({ id: 'window-other', profileId: 'profile-b', partition: 'persist:profile-b' });
    const before = tabs.snapshot();
    const result = tabs.transferTab('tab-1', 'window-other');
    expect(result.success).toBe(false);
    expect(tabs.snapshot()).toEqual(before);
  });

  it('returns a read-only, deterministic multi-selection without changing active state', () => {
    const { tabs } = domain();
    const activeBefore = tabs.getWindow('window-a')?.activeTabId;
    const selection = tabs.selectTabs('window-a', ['tab-3', 'tab-1'], 'tab-3');
    expect(selection).toMatchObject({ success: true, value: { orderedTabIds: ['tab-3', 'tab-1'], anchorTabId: 'tab-3' } });
    expect(tabs.getWindow('window-a')?.activeTabId).toBe(activeBefore);
    expect(tabs.selectTabs('window-a', ['tab-3', 'outside']).success).toBe(false);
  });
});

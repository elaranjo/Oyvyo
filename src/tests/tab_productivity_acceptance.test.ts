import { describe, expect, it } from 'vitest';
import { TabDomain } from '../main/tab_domain';

describe('tab productivity acceptance harness', () => {
  it('handles dozens of tabs, pin, groups, search, batch close and restart serialization', () => {
    const domain = new TabDomain({ now: () => 1_700_000_000_000 });
    domain.registerWindow({ id: 'window-a', profileId: 'profile-a', partition: 'persist:profile-a' });
    for (let index = 0; index < 40; index += 1) {
      domain.upsertTab({
        id: `tab-${index}`,
        windowId: 'window-a',
        profileId: 'profile-a',
        partition: 'persist:profile-a',
        url: `https://example.com/${index}`,
        title: `Research ${index}`,
      });
    }
    domain.setPinned('tab-0', true);
    domain.createGroup('window-a', 'group-research', 'Research', 'blue');
    domain.moveTabToGroup('tab-1', 'group-research');
    domain.moveTabToGroup('tab-2', 'group-research');
    expect(domain.search('Research 2', 'profile-a').map((result) => result.tabId)).toContain('tab-2');
    const closeResult = domain.closeMany(['tab-3', 'tab-4', 'tab-5']);
    expect(closeResult.success).toBe(true);
    const persisted = domain.serialize('profile-a');
    expect(persisted.windows[0].tabs).toHaveLength(37);
    expect(persisted.windows[0].tabs.some((tab) => tab.audible)).toBe(false);
    expect(persisted.windows[0].tabs.find((tab) => tab.id === 'tab-0')?.pinned).toBe(true);
  });
});

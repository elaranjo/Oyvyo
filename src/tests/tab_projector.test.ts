import { describe, expect, it } from 'vitest';
import { diffTabSnapshots, projectTabMedia } from '../main/tab_projector';
import type { TabDomainSnapshot } from '../main/tab_domain';

const snapshot = (overrides: Partial<any> = {}): TabDomainSnapshot => ({
  schemaVersion: 1,
  revision: overrides.revision ?? 1,
  windows: [{
    id: 'window-a', profileId: 'profile-a', partition: 'persist:profile-a', orderedTabIds: ['tab-a'], activeTabId: 'tab-a', mruTabIds: ['tab-a'], groupIds: [], revision: 1, closingPolicy: 'new-tab', groups: [],
    tabs: [{ id: 'tab-a', windowId: 'window-a', profileId: 'profile-a', partition: 'persist:profile-a', url: 'https://example.com/', title: 'Example', pinned: false, muted: Boolean(overrides.muted), audible: Boolean(overrides.audible), documentGeneration: overrides.documentGeneration ?? 0, mediaRevision: overrides.mediaRevision ?? 0, lastAccessed: 1, isLoading: Boolean(overrides.loading), order: 0, active: true }],
  }],
});

describe('tab snapshot projector', () => {
  it('produces equivalent full and incremental media/loading projections', () => {
    const before = snapshot();
    const after = snapshot({ revision: 2, muted: true, audible: true, mediaRevision: 3, loading: true });
    const delta = diffTabSnapshots(before, after);
    expect(delta.updated).toHaveLength(1);
    expect(delta.media[0]).toMatchObject({ tabId: 'tab-a', revision: 3, audible: true, muted: true });
    expect(delta.loading[0]).toMatchObject({ tabId: 'tab-a', isLoading: true });
    expect(projectTabMedia(after)[0]).toEqual(delta.media[0]);
  });

  it('reports removals and initial additions deterministically', () => {
    const first = diffTabSnapshots(undefined, snapshot());
    expect(first.added).toHaveLength(1);
    const empty: TabDomainSnapshot = { schemaVersion: 1, revision: 2, windows: [] };
    expect(diffTabSnapshots(snapshot(), empty).removed).toEqual(['tab-a']);
  });
});

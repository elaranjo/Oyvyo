import type { TabSnapshot, TabDomainSnapshot, MediaState } from './tab_domain';

export interface TabDelta {
  revision: number;
  added: TabSnapshot[];
  updated: TabSnapshot[];
  removed: string[];
  media: MediaState[];
  loading: Array<{ tabId: string; isLoading: boolean; errorCategory?: string }>;
}

export function projectTabSnapshot(snapshot: TabDomainSnapshot): TabSnapshot[] {
  return snapshot.windows.flatMap((window) => window.tabs.map((tab) => ({ ...tab })));
}

export function projectTabMedia(snapshot: TabDomainSnapshot): MediaState[] {
  return projectTabSnapshot(snapshot).map((tab) => ({
    tabId: tab.id,
    documentGeneration: tab.documentGeneration,
    revision: tab.mediaRevision,
    audible: tab.audible,
    muted: tab.muted,
  }));
}

export function diffTabSnapshots(previous: TabDomainSnapshot | undefined, current: TabDomainSnapshot): TabDelta {
  const before = new Map(projectTabSnapshot(previous ?? { schemaVersion: 1, revision: 0, windows: [] }).map((tab) => [tab.id, tab]));
  const after = new Map(projectTabSnapshot(current).map((tab) => [tab.id, tab]));
  const added: TabSnapshot[] = [];
  const updated: TabSnapshot[] = [];
  const media: MediaState[] = [];
  const loading: TabDelta['loading'] = [];
  for (const [id, tab] of after) {
    const old = before.get(id);
    if (!old) added.push(tab);
    else if (JSON.stringify(old) !== JSON.stringify(tab)) updated.push(tab);
    if (!old || old.audible !== tab.audible || old.muted !== tab.muted || old.mediaRevision !== tab.mediaRevision || old.documentGeneration !== tab.documentGeneration) {
      media.push({ tabId: id, documentGeneration: tab.documentGeneration, revision: tab.mediaRevision, audible: tab.audible, muted: tab.muted });
    }
    if (!old || old.isLoading !== tab.isLoading || old.errorCategory !== tab.errorCategory) loading.push({ tabId: id, isLoading: tab.isLoading, errorCategory: tab.errorCategory });
  }
  const removed = [...before.keys()].filter((id) => !after.has(id));
  return { revision: current.revision, added, updated, removed, media, loading };
}

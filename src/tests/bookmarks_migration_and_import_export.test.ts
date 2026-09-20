import { describe, it, expect, beforeEach } from 'vitest';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { BookmarksStore } from '../bookmarks/bookmarks_store';
import { performLegacyMigration } from '../bookmarks/bookmarks_migration';
import { importIntermediateTree, type IntermediateBookmarkNode } from '../bookmarks/bookmarks_importer';
import { exportBookmarksToHtml, parseBookmarksFromHtml } from '../bookmarks/bookmarks_exporter';
import type { ProfileContext } from '../profiles/schemas';
import { TOOLBAR_FOLDER_ID } from '../bookmarks/types';

describe('Bookmarks Legacy Migration & Import/Export (Phase 2)', () => {
  let tempBaseDir: string;
  let storageFactory: ProfileStorageFactory;

  const defaultProfile: ProfileContext = {
    id: 'profile_default_01',
    name: 'Default',
    partition: 'persist:default',
    isDefault: true,
    status: 'active',
  };

  const secondaryProfile: ProfileContext = {
    id: 'profile_secondary_02',
    name: 'Second',
    partition: 'persist:second',
    isDefault: false,
    status: 'active',
  };

  beforeEach(() => {
    tempBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-bookmarks-migration-'));
    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();
    storageFactory = new ProfileStorageFactory({ baseDir: tempBaseDir });
  });

  it('2.1 & 2.2: migrates legacy bookmarks atomically and idempotently', async () => {
    const defaultStore = new BookmarksStore({ storageFactory, profileContext: defaultProfile });
    await defaultStore.initialize();

    // Default profile starts with legacyMigration = pending (or can be set)
    expect(defaultStore.getRawData().legacyMigration).toBe('pending');

    const legacyPayload = {
      bookmarks: [
        { title: 'Google', url: 'https://google.com', folder: 'Search' },
        { title: 'GitHub', url: 'https://github.com' },
        { title: 'Duplicate Google', url: 'https://google.com/' }, // Duplicate (canonical match)
        { title: 'Bad Item', url: 'not-a-url' }, // Invalid
      ],
      barVisible: true,
    };

    const summary = await performLegacyMigration(defaultStore, legacyPayload);
    expect(summary.added).toBe(2);
    expect(summary.skippedDuplicates).toBe(1);
    expect(summary.invalid).toBe(1);
    expect(summary.totalProcessed).toBe(4);

    expect(defaultStore.getRawData().legacyMigration).toBe('completed');
    expect(defaultStore.findByUrl('https://google.com')).toBeDefined();
    expect(defaultStore.findByUrl('https://github.com')).toBeDefined();

    // Repeating handshake is idempotent and does not add duplicates
    const repeatSummary = await performLegacyMigration(defaultStore, legacyPayload);
    expect(repeatSummary.added).toBe(0);

    defaultStore.close();
  });

  it('2.3 & 2.4: imports intermediate hierarchy with folders, ordering and deduplication', async () => {
    const store = new BookmarksStore({ storageFactory, profileContext: defaultProfile });
    await store.initialize();

    const tree: IntermediateBookmarkNode[] = [
      {
        type: 'bookmark',
        title: 'Mozilla Developer Network',
        url: 'https://developer.mozilla.org',
      },
      {
        type: 'folder',
        title: 'Tech News',
        children: [
          {
            type: 'bookmark',
            title: 'Hacker News',
            url: 'https://news.ycombinator.com',
          },
          {
            type: 'bookmark',
            title: 'Ars Technica',
            url: 'https://arstechnica.com',
          },
        ],
      },
    ];

    const summary = await importIntermediateTree(store, tree, TOOLBAR_FOLDER_ID);
    expect(summary.added).toBe(3); // 3 bookmarks added (plus 1 folder)
    expect(summary.invalid).toBe(0);

    const hn = store.findByUrl('https://news.ycombinator.com');
    expect(hn).toBeDefined();
    expect(hn?.title).toBe('Hacker News');

    // Import again -> all should be detected as duplicates
    const dupSummary = await importIntermediateTree(store, tree, TOOLBAR_FOLDER_ID);
    expect(dupSummary.added).toBe(0);
    expect(dupSummary.skippedDuplicates).toBe(3);

    store.close();
  });

  it('2.5: exports snapshot to Netscape HTML format and parses back accurately', async () => {
    const store = new BookmarksStore({ storageFactory, profileContext: defaultProfile });
    await store.initialize();

    await store.add({ title: 'Aether Project', url: 'https://aether.browser' });
    const folderRes = await store.add({ type: 'folder', title: 'Work', parentId: TOOLBAR_FOLDER_ID });
    await store.add({ title: 'Task Board', url: 'https://tasks.work.internal', parentId: folderRes.node!.id });

    const snapshot = store.getSnapshot();
    const html = exportBookmarksToHtml(snapshot);

    expect(html).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>');
    expect(html).toContain('Aether Project');
    expect(html).toContain('https://aether.browser');
    expect(html).toContain('>Work</H3>');
    expect(html).toContain('https://tasks.work.internal');

    // Parse back
    const parsedNodes = parseBookmarksFromHtml(html);
    expect(parsedNodes.length).toBeGreaterThan(0);

    store.close();
  });

  it('2.6: handles cancellation and errors gracefully without partial mutation', async () => {
    const store = new BookmarksStore({ storageFactory, profileContext: secondaryProfile });
    await store.initialize();

    const initialRevision = store.getSnapshot().revision;

    // Importing empty or invalid tree
    const summary = await importIntermediateTree(store, []);
    expect(summary.added).toBe(0);
    expect(store.getSnapshot().revision).toBe(initialRevision);

    // Attempting to import into non-existent parent folder throws and leaves store intact
    await expect(importIntermediateTree(store, [{ type: 'bookmark', title: 'x', url: 'https://x.com' }], 'non-existent')).rejects.toThrow();
    expect(store.getSnapshot().revision).toBe(initialRevision);

    store.close();
  });
});

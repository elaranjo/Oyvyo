import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BookmarkManager } from '../ui/BookmarkManager';
import { BookmarksStore } from '../bookmarks/bookmarks_store';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import path from 'path';
import fs from 'fs';
import os from 'os';
import type { ProfileContext } from '../profiles/schemas';
import { TOOLBAR_FOLDER_ID, OTHER_FOLDER_ID } from '../bookmarks/types';

describe('Bookmarks Shared Surfaces and UI Integration (Phase 3)', () => {
  let tempBaseDir: string;
  let storageFactory: ProfileStorageFactory;
  let store: BookmarksStore;

  const profile: ProfileContext = {
    id: 'profile_clean_test01',
    name: 'CleanProfile',
    partition: 'persist:clean',
    isDefault: false,
    status: 'active',
  };

  beforeEach(async () => {
    BookmarkManager.resetForTesting();
    tempBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-bookmarks-surfaces-'));
    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();

    storageFactory = new ProfileStorageFactory({ baseDir: tempBaseDir });
    store = new BookmarksStore({ storageFactory, profileContext: profile });
    await store.initialize();

    // Mock window.electronBrowser methods to proxy to our store
    (global as any).window = {
      electronBrowser: {
        getBookmarksSnapshot: vi.fn(async () => ({ success: true, snapshot: store.getSnapshot() })),
        findBookmarkByUrl: vi.fn(async (url: string) => {
          const bm = store.findByUrl(url);
          return { success: true, bookmark: bm, isBookmarked: Boolean(bm) };
        }),
        queryBookmarks: vi.fn(async (q: string) => ({ success: true, results: store.query(q) })),
        addBookmark: vi.fn(async (input: any, baseRev?: number) => store.add(input, baseRev)),
        updateBookmark: vi.fn(async (id: string, updates: any, baseRev?: number) =>
          store.update(id, updates, baseRev)
        ),
        removeBookmark: vi.fn(async (id: string, baseRev?: number) => store.remove(id, baseRev)),
        moveBookmark: vi.fn(async (input: any, baseRev?: number) => store.move(input, baseRev)),
        reorderBookmarks: vi.fn(async (input: any, baseRev?: number) => store.reorder(input, baseRev)),
        setBookmarkBarPreferences: vi.fn(async (prefs: any, baseRev?: number) =>
          store.setBarPreferences(prefs, baseRev)
        ),
        onBookmarksChanged: vi.fn(),
      },
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
    };
  });

  it('3.1: BookmarkManager operates via profile-scoped store without writing to localStorage', async () => {
    await BookmarkManager.initialize();

    const added = await BookmarkManager.add({
      title: 'Aether Engine',
      url: 'https://aether.browser.dev',
      parentId: TOOLBAR_FOLDER_ID,
    });
    expect(added).toBeDefined();
    expect(added?.url).toBe('https://aether.browser.dev/');

    // Confirm nothing was written to localStorage
    expect(window.localStorage.setItem).not.toHaveBeenCalled();

    // Query back
    const all = await BookmarkManager.getAll();
    expect(all.length).toBe(1);
    expect(all[0].title).toBe('Aether Engine');
  });

  it('3.2: star lookup accurately reflects bookmark existence and avoids duplicate creation', async () => {
    await BookmarkManager.initialize();

    // Not bookmarked initially
    let lookup = await BookmarkManager.findByUrl('https://github.com');
    expect(lookup).toBeNull();

    // Save bookmark
    await BookmarkManager.add({
      title: 'GitHub',
      url: 'https://github.com',
      parentId: TOOLBAR_FOLDER_ID,
    });

    lookup = await BookmarkManager.findByUrl('https://github.com');
    expect(lookup).toBeDefined();
    expect(lookup?.title).toBe('GitHub');

    // Canonical matching (trailing slash)
    const canonicalLookup = await BookmarkManager.findByUrl('https://github.com/');
    expect(canonicalLookup).toBeDefined();
    expect(canonicalLookup?.id).toBe(lookup?.id);
  });

  it('3.3: hierarchical manager CRUD (folders, reordering, moves)', async () => {
    await BookmarkManager.initialize();

    const folder = await BookmarkManager.addFolder({ title: 'Dev Tools', parentId: TOOLBAR_FOLDER_ID });
    expect(folder).toBeDefined();

    const bm = await BookmarkManager.add({
      title: 'TypeScript',
      url: 'https://typescriptlang.org',
      parentId: folder.id,
    });
    expect(bm?.parentId).toBe(folder.id);

    // Update title
    await BookmarkManager.update(bm!.id, { title: 'TypeScript Docs' });
    const updated = await BookmarkManager.findByUrl('https://typescriptlang.org');
    expect(updated?.title).toBe('TypeScript Docs');

    // Move to Other folder
    await BookmarkManager.move(bm!.id, OTHER_FOLDER_ID);
    const moved = await BookmarkManager.findByUrl('https://typescriptlang.org');
    expect(moved?.parentId).toBe(OTHER_FOLDER_ID);

    // Delete folder
    await BookmarkManager.remove(folder.id);
    const snap = await BookmarkManager.getSnapshot();
    expect(snap?.nodes[folder.id]).toBeUndefined();
  });

  it('3.6: clean profile starts empty with 0 user bookmarks', async () => {
    const freshStore = new BookmarksStore({ storageFactory, profileContext: profile });
    await freshStore.initialize();

    const snapshot = freshStore.getSnapshot();
    const userBookmarks = Object.values(snapshot.nodes).filter((n) => n.type === 'bookmark');
    expect(userBookmarks.length).toBe(0);

    freshStore.close();
  });
});

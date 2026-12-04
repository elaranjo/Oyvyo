import { describe, it, expect, beforeEach, vi } from 'vitest';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { BookmarksStore } from '../bookmarks/bookmarks_store';
import { TOOLBAR_FOLDER_ID, OTHER_FOLDER_ID } from '../bookmarks/types';
import type { ProfileContext } from '../profiles/schemas';

describe('BookmarksStore and Tree Operations (Tasks 1.3 & 1.4)', () => {
  let tempBaseDir: string;
  let storageFactory: ProfileStorageFactory;
  const profileA: ProfileContext = { id: 'profile_default_01', name: 'Default', partition: 'persist:default', isDefault: true, status: 'active' };
  const profileB: ProfileContext = { id: 'profile_work_user_02', name: 'Work', partition: 'persist:work', isDefault: false, status: 'active' };

  beforeEach(() => {
    tempBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-bookmarks-store-'));
    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();
    storageFactory = new ProfileStorageFactory({ baseDir: tempBaseDir });
  });

  it('initializes store atomically and isolates data between two ProfileContexts', async () => {
    const storeA = new BookmarksStore({ storageFactory, profileContext: profileA });
    const storeB = new BookmarksStore({ storageFactory, profileContext: profileB });

    await storeA.initialize();
    await storeB.initialize();

    // Add bookmark in Profile A
    const resA = await storeA.add({
      title: 'Site A',
      url: 'https://site-a.com',
      parentId: TOOLBAR_FOLDER_ID,
    });
    expect(resA.success).toBe(true);

    // Add bookmark in Profile B
    const resB = await storeB.add({
      title: 'Site B',
      url: 'https://site-b.com',
      parentId: TOOLBAR_FOLDER_ID,
    });
    expect(resB.success).toBe(true);

    // Verify isolation
    expect(storeA.findByUrl('https://site-a.com')).toBeDefined();
    expect(storeA.findByUrl('https://site-b.com')).toBeUndefined();

    expect(storeB.findByUrl('https://site-b.com')).toBeDefined();
    expect(storeB.findByUrl('https://site-a.com')).toBeUndefined();

    storeA.close();
    storeB.close();
  });

  it('does not log raw store errors or profile IDs when falling back to default bookmarks', async () => {
    const marker = 'SYNTHETIC_PRIVATE_BOOKMARK_URL_TOKEN_554';
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(storageFactory, 'openStore').mockResolvedValue({
      read: async () => { throw new Error(`https://private.test/?token=${marker}`); },
      write: async () => {},
    } as any);
    const store = new BookmarksStore({ storageFactory, profileContext: profileA });

    try {
      await store.initialize();
      expect(warning).toHaveBeenCalledWith('[BookmarksStore] Failed to read store; resetting to default:', 'Error');
      expect(JSON.stringify(warning.mock.calls)).not.toContain(marker);
      expect(JSON.stringify(warning.mock.calls)).not.toContain(profileA.id);
    } finally { warning.mockRestore(); }
  });

  it('persists changes and reloads correctly on restart', async () => {
    const store = new BookmarksStore({ storageFactory, profileContext: profileA });
    await store.initialize();

    await store.add({
      title: 'Persistent Bookmark',
      url: 'https://persist.org',
    });

    const folderRes = await store.add({
      type: 'folder',
      title: 'My Folder',
      parentId: TOOLBAR_FOLDER_ID,
    });

    const folderId = folderRes.node!.id;
    await store.add({
      title: 'Inside Folder',
      url: 'https://inside.org',
      parentId: folderId,
    });

    store.close();

    // Reopen store
    const reopened = new BookmarksStore({ storageFactory, profileContext: profileA });
    await reopened.initialize();

    const snap = reopened.getSnapshot();
    expect(snap.nodes[folderId]).toBeDefined();
    expect(reopened.findByUrl('https://inside.org')).toBeDefined();
    expect(snap.nodes[folderId].title).toBe('My Folder');

    reopened.close();
  });

  it('supports move, update, reorder and remove operations', async () => {
    const store = new BookmarksStore({ storageFactory, profileContext: profileA });
    await store.initialize();

    const bm1 = await store.add({ title: 'Item 1', url: 'https://item1.com' });
    const bm2 = await store.add({ title: 'Item 2', url: 'https://item2.com' });
    const folder = await store.add({ type: 'folder', title: 'Work Folder', parentId: OTHER_FOLDER_ID });

    // Update
    await store.update(bm1.node!.id, { title: 'Item 1 Updated' });
    expect(store.findByUrl('https://item1.com')?.title).toBe('Item 1 Updated');

    // Move bm1 into folder
    await store.move({ id: bm1.node!.id, targetParentId: folder.node!.id });
    const updatedBm1 = store.getSnapshot().nodes[bm1.node!.id];
    expect(updatedBm1.parentId).toBe(folder.node!.id);

    // Reorder inside toolbar
    const bm3 = await store.add({ title: 'Item 3', url: 'https://item3.com' });
    await store.reorder({
      parentId: TOOLBAR_FOLDER_ID,
      orderedChildIds: [bm3.node!.id, bm2.node!.id],
    });
    const toolbarFolder: any = store.getSnapshot().nodes[TOOLBAR_FOLDER_ID];
    expect(toolbarFolder.children).toEqual([bm3.node!.id, bm2.node!.id]);

    // Remove folder deletes descendants
    await store.remove(folder.node!.id);
    expect(store.findByUrl('https://item1.com')).toBeUndefined();
    expect(store.getSnapshot().nodes[folder.node!.id]).toBeUndefined();

    store.close();
  });

  it('detects and rejects baseRevision conflicts', async () => {
    const store = new BookmarksStore({ storageFactory, profileContext: profileA });
    await store.initialize();

    const initialRevision = store.getSnapshot().revision;
    await store.add({ title: 'Edit 1', url: 'https://edit1.com' });

    // Attempt mutation with stale base revision
    await expect(
      store.add({ title: 'Edit 2', url: 'https://edit2.com' }, initialRevision)
    ).rejects.toThrow(/Conflict: store revision/);

    store.close();
  });
});

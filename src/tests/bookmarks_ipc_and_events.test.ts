import { describe, it, expect, beforeEach, vi } from 'vitest';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { EventEmitter } from 'events';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { BookmarksService } from '../bookmarks/bookmarks_service';
import { registerBookmarksIpcHandlers } from '../bookmarks/bookmarks_ipc';
import type { ProfileContext } from '../profiles/schemas';
import { TOOLBAR_FOLDER_ID } from '../bookmarks/types';

const { handleMap, handleMock } = vi.hoisted(() => {
  const map = new Map<string, (event: any, ...args: any[]) => Promise<any>>();
  return {
    handleMap: map,
    handleMock: vi.fn((channel: string, fn: any) => {
      map.set(channel, fn);
    }),
  };
});

vi.mock('electron', () => ({
  ipcMain: {
    handle: handleMock,
  },
}));

function makeMockSender(id: number) {
  const emitter = new EventEmitter() as any;
  emitter.id = id;
  let destroyed = false;
  emitter.isDestroyed = () => destroyed;
  emitter.destroy = () => {
    destroyed = true;
    emitter.emit('destroyed');
  };
  emitter.send = vi.fn();
  return emitter;
}

describe('Bookmarks IPC and Event Isolation (Task 1.6)', () => {
  let tempBaseDir: string;
  let storageFactory: ProfileStorageFactory;
  let bookmarksService: BookmarksService;

  const profileA: ProfileContext = {
    id: 'profile_default_01',
    name: 'Default',
    partition: 'persist:default',
    isDefault: true,
    status: 'active',
  };

  const profileB: ProfileContext = {
    id: 'profile_work_user_02',
    name: 'Work',
    partition: 'persist:work',
    isDefault: false,
    status: 'active',
  };

  let senderA: any;
  let senderB: any;
  let senderUnregistered: any;

  beforeEach(() => {
    tempBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-bookmarks-ipc-'));
    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();
    windowContextRegistry.clear();
    handleMap.clear();

    senderA = makeMockSender(101);
    senderB = makeMockSender(202);
    senderUnregistered = makeMockSender(999);

    storageFactory = new ProfileStorageFactory({ baseDir: tempBaseDir });
    bookmarksService = new BookmarksService({ storageFactory });

    registerBookmarksIpcHandlers(bookmarksService);

    windowContextRegistry.bindWebContents(senderA, profileA);
    windowContextRegistry.bindWebContents(senderB, profileB);
  });

  it('rejects unauthorized/unregistered senders', async () => {
    const getSnapshotHandler = handleMap.get('bookmarks:get-snapshot');
    expect(getSnapshotHandler).toBeDefined();

    const res = await getSnapshotHandler!({ sender: senderUnregistered });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Unauthorized or unregistered sender/);
  });

  it('isolates mutations and events between ProfileContext A and B', async () => {
    const addHandler = handleMap.get('bookmarks:add')!;
    const getSnapshotHandler = handleMap.get('bookmarks:get-snapshot')!;
    const findByUrlHandler = handleMap.get('bookmarks:find-by-url')!;

    // Profile A adds a bookmark
    const addResA = await addHandler(
      { sender: senderA },
      { title: 'Alpha Site', url: 'https://alpha.com', parentId: TOOLBAR_FOLDER_ID }
    );
    expect(addResA.success).toBe(true);

    // Profile A should receive change event, Profile B should not
    expect(senderA.send).toHaveBeenCalledWith('bookmarks:changed', {
      profileId: profileA.id,
      revision: addResA.revision,
    });
    expect(senderB.send).not.toHaveBeenCalled();

    // Query from Profile A
    const snapA = await getSnapshotHandler({ sender: senderA });
    expect(snapA.success).toBe(true);
    expect(snapA.snapshot.revision).toBe(addResA.revision);

    const lookupA = await findByUrlHandler({ sender: senderA }, 'https://alpha.com');
    expect(lookupA.success).toBe(true);
    expect(lookupA.isBookmarked).toBe(true);

    // Query from Profile B - should not see Profile A's bookmark
    const snapB = await getSnapshotHandler({ sender: senderB });
    expect(snapB.success).toBe(true);
    expect(snapB.snapshot.revision).toBe(1);

    const lookupB = await findByUrlHandler({ sender: senderB }, 'https://alpha.com');
    expect(lookupB.success).toBe(true);
    expect(lookupB.isBookmarked).toBe(false);

    bookmarksService.closeAll();
  });
});

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { DownloadCoordinator } from '../downloads/download_coordinator';
import { registerDownloadIpc } from '../downloads/download_ipc';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { registerDownloadsStoreManifest } from '../downloads/download_store';
import { createProfileContext } from '../profiles/schemas';
import { windowContextRegistry } from '../profiles/window_context_registry';
import fs from 'fs';
import path from 'path';
import os from 'os';

const handleMap = new Map<string, (...args: unknown[]) => unknown>();

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, listener: (...args: unknown[]) => unknown) => {
      handleMap.set(channel, listener);
    }),
    removeHandler: vi.fn((channel: string) => {
      handleMap.delete(channel);
    }),
  },
  shell: {
    openPath: vi.fn(async (targetPath: string) => {
      if (!fs.existsSync(targetPath)) return 'File not found';
      return '';
    }),
    showItemInFolder: vi.fn((targetPath: string) => { void targetPath; }),
  },
}));

describe('Restricted IPC and System Actions (Group 5)', () => {
  let tmpDir: string;
  let storageFactory: ProfileStorageFactory;
  let coordinator: DownloadCoordinator;
  let cleanupIpc: () => void;

  const profileContext1 = createProfileContext(
    {
      id: 'profile-ipc-1',
      name: 'IPC Test Profile',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:ipc',
    true
  );

  beforeEach(() => {
    storeManifestRegistry.unlockForTesting();
    registerDownloadsStoreManifest();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-ipc-test-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
    coordinator = new DownloadCoordinator({ storageFactory });

    cleanupIpc = registerDownloadIpc({
      coordinator,
      getMainWindow: () => null,
    });
  });

  afterEach(() => {
    if (cleanupIpc) cleanupIpc();
    windowContextRegistry.clear();
    storageFactory.closeAllHandlesForProfile(profileContext1.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  describe('5.1 IPC Queries and Clamping', () => {
    it('clamps query parameters within safe boundaries', async () => {
      const store = await coordinator.getStoreForProfile(profileContext1);
      // Insert multiple items
      for (let i = 0; i < 15; i++) {
        await store?.upsertDownload({
          id: `dl-query-${i}`,
          profileId: profileContext1.id,
          isPrivate: false,
          url: `https://example.com/file-${i}.txt`,
          origin: 'https://example.com',
          filename: `file-${i}.txt`,
          savePath: path.join(tmpDir, `file-${i}.txt`),
          totalBytes: 100,
          receivedBytes: 100,
          state: 'completed',
          dangerType: 'safe',
          startTime: Date.now() + i,
          paused: false,
          canResume: false,
        });
      }

      const res = await coordinator.queryDownloads(profileContext1, { limit: 5, offset: 0 });
      expect(res.items.length).toBe(5);
      expect(res.totalCount).toBe(15);
      expect(res.hasMore).toBe(true);

      const searchRes = await coordinator.queryDownloads(profileContext1, { search: 'file-1' });
      expect(searchRes.items.length).toBeGreaterThan(0);
      for (const itm of searchRes.items) {
        expect(itm.filename).toContain('file-1');
      }
    });

    it('adds the store owner partition to legacy records and hides corrupted cross-scope rows', async () => {
      const store = await coordinator.getStoreForProfile(profileContext1);
      const downloads = (store as any).inMemoryData.downloads as Record<string, any>;
      const row = (id: string, overrides: Record<string, unknown> = {}) => ({
        id,
        profileId: profileContext1.id,
        isPrivate: false,
        url: `https://example.com/${id}.txt`,
        origin: 'https://example.com',
        filename: `${id}.txt`,
        savePath: path.join(tmpDir, `${id}.txt`),
        totalBytes: 1,
        receivedBytes: 1,
        state: 'completed',
        dangerType: 'safe',
        startTime: Date.now(),
        paused: false,
        canResume: false,
        ...overrides,
      });
      downloads['legacy-no-partition'] = row('legacy-no-partition');
      downloads['wrong-partition'] = row('wrong-partition', { partition: 'persist:other' });
      downloads['private-row'] = row('private-row', { isPrivate: true, partition: 'transient:private' });

      expect(store?.getDownload('legacy-no-partition')?.partition).toBe(profileContext1.partition);
      expect(store?.getDownload('wrong-partition')).toBeNull();
      expect(store?.getDownload('private-row')).toBeNull();
      expect(store?.queryDownloads().items.map((item) => item.id)).toEqual(['legacy-no-partition']);
    });
  });

  describe('5.2 Open and Show System Actions Security', () => {
    it('rejects opening or showing non-existent files with structured error', async () => {
      const store = await coordinator.getStoreForProfile(profileContext1);
      const fakePath = path.join(tmpDir, 'non_existent_file.pdf');

      await store?.upsertDownload({
        id: 'dl-non-exist',
        profileId: profileContext1.id,
        isPrivate: false,
        url: 'https://example.com/non_exist.pdf',
        origin: 'https://example.com',
        filename: 'non_exist.pdf',
        savePath: fakePath,
        totalBytes: 500,
        receivedBytes: 500,
        state: 'completed',
        dangerType: 'safe',
        startTime: Date.now(),
        paused: false,
        canResume: false,
      });

      const openRes = await coordinator.executeCommand('dl-non-exist', 'open', profileContext1);
      expect(openRes.success).toBe(false);
      expect(openRes.error).toContain('File does not exist on disk');

      const showRes = await coordinator.executeCommand('dl-non-exist', 'show', profileContext1);
      expect(showRes.success).toBe(false);
      expect(showRes.error).toContain('File does not exist on disk');
    });

    it('rejects opening items that are not in completed state', async () => {
      const store = await coordinator.getStoreForProfile(profileContext1);
      await store?.upsertDownload({
        id: 'dl-in-progress',
        profileId: profileContext1.id,
        isPrivate: false,
        url: 'https://example.com/progressing.pdf',
        origin: 'https://example.com',
        filename: 'progressing.pdf',
        savePath: path.join(tmpDir, 'progressing.pdf'),
        totalBytes: 500,
        receivedBytes: 250,
        state: 'progressing',
        dangerType: 'safe',
        startTime: Date.now(),
        paused: false,
        canResume: true,
      });

      const openRes = await coordinator.executeCommand('dl-in-progress', 'open', profileContext1);
      expect(openRes.success).toBe(false);
    });
  });

  describe('5.3 Context and Profile Mismatch Rejection', () => {
    it('rejects malformed download query and command payloads with a stable error code', async () => {
      const sender = new EventEmitter() as any;
      const frame = { isDestroyed: () => false, parent: null };
      sender.id = 990;
      sender.mainFrame = frame;
      sender.isDestroyed = () => false;
      const ownerWindow = { id: 990, webContents: sender, isDestroyed: () => false } as any;
      windowContextRegistry.bindWindow(ownerWindow, profileContext1);
      const invocation = { sender, senderFrame: frame };
      const queryHandler = handleMap.get('download-query')!;
      const commandHandler = handleMap.get('download-command')!;
      const querySpy = vi.spyOn(coordinator, 'queryDownloads');
      const commandSpy = vi.spyOn(coordinator, 'executeCommand');

      await expect(queryHandler(invocation, { partition: 'persist:other' }))
        .resolves.toMatchObject({ success: false, error: 'INVALID_ARGUMENT' });
      await expect(queryHandler(invocation, { limit: Number.POSITIVE_INFINITY }))
        .resolves.toMatchObject({ success: false, error: 'INVALID_ARGUMENT' });
      await expect(queryHandler(invocation, { state: 'unknown' }))
        .resolves.toMatchObject({ success: false, error: 'INVALID_ARGUMENT' });
      await expect(commandHandler(invocation, { id: 'dl-test', command: 'cancel', partition: 'persist:other' }))
        .resolves.toMatchObject({ success: false, error: 'INVALID_ARGUMENT' });
      await expect(commandHandler(invocation, { id: '', command: 'cancel' }))
        .resolves.toMatchObject({ success: false, error: 'INVALID_ARGUMENT' });

      expect(querySpy).not.toHaveBeenCalled();
      expect(commandSpy).not.toHaveBeenCalled();
    });

    it.each(['download-query', 'download-command'] as const)(
      'discards %s result if the trusted sender is destroyed during the coordinator await',
      async (channel) => {
        const sender = new EventEmitter() as any;
        const frame = { isDestroyed: () => false, parent: null };
        sender.id = 989;
        sender.mainFrame = frame;
        sender.isDestroyed = () => false;
        const ownerWindow = { id: 989, webContents: sender, isDestroyed: () => false } as any;
        windowContextRegistry.bindWindow(ownerWindow, profileContext1);

        let complete!: (value: any) => void;
        const resultPromise = new Promise<any>((resolve) => { complete = resolve; });
        if (channel === 'download-query') {
          vi.spyOn(coordinator, 'queryDownloads').mockReturnValueOnce(resultPromise as any);
        } else {
          vi.spyOn(coordinator, 'executeCommand').mockReturnValueOnce(resultPromise as any);
        }
        const invoke = handleMap.get(channel)!;
        const pending = channel === 'download-query'
          ? invoke({ sender, senderFrame: frame }, {})
          : invoke({ sender, senderFrame: frame }, { id: 'dl-race', command: 'cancel' });

        sender.isDestroyed = () => true;
        complete({ success: true, items: [] });

        await expect(pending).resolves.toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
      }
    );

    it('routes progress to every authorized owner window and no other profile or partition', () => {
      const makeOwner = (id: number, context: typeof profileContext1) => {
        const webContents = new EventEmitter() as any;
        webContents.id = id;
        webContents.isDestroyed = () => false;
        webContents.send = vi.fn();
        const owner = { id, webContents, isDestroyed: () => false } as any;
        windowContextRegistry.bindWindow(owner, context);
        return { owner, webContents };
      };
      const primary = makeOwner(981, profileContext1);
      const secondary = makeOwner(982, profileContext1);
      const otherPartition = makeOwner(983, { ...profileContext1, partition: 'persist:another-partition' });
      const otherProfile = createProfileContext({
        id: 'profile-ipc-other',
        name: 'Other Profile',
        status: 'active',
        schemaVersion: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }, 'persist:other-profile', false);
      const other = makeOwner(984, otherProfile);

      (coordinator as any).onDownloadEventCallback({
        item: { id: 'dl-event', profileId: profileContext1.id, partition: profileContext1.partition },
      });

      expect(primary.webContents.send).toHaveBeenCalledWith('download-updated', expect.any(Object));
      expect(secondary.webContents.send).toHaveBeenCalledWith('download-updated', expect.any(Object));
      expect(otherPartition.webContents.send).not.toHaveBeenCalled();
      expect(other.webContents.send).not.toHaveBeenCalled();
    });

    it('delivers events only to the matching persistent or private owner and stops after private teardown', () => {
      const makeOwner = (id: number, context: typeof profileContext1) => {
        const webContents = new EventEmitter() as any;
        webContents.id = id;
        webContents.isDestroyed = () => false;
        webContents.send = vi.fn();
        const owner = { id, webContents, isDestroyed: () => false } as any;
        windowContextRegistry.bindWindow(owner, context);
        return { owner, webContents };
      };
      const persistentA = makeOwner(985, profileContext1);
      const persistentB = makeOwner(986, profileContext1);
      const privatePartition = 'transient:private-window-985';
      const privateOwner = makeOwner(987, { ...profileContext1, partition: privatePartition });
      const deliver = (partition: string) => (coordinator as any).onDownloadEventCallback({
        item: { id: `event-${partition}`, profileId: profileContext1.id, partition },
      });

      deliver(profileContext1.partition);
      expect(persistentA.webContents.send).toHaveBeenCalledOnce();
      expect(persistentB.webContents.send).toHaveBeenCalledOnce();
      expect(privateOwner.webContents.send).not.toHaveBeenCalled();

      deliver(privatePartition);
      expect(privateOwner.webContents.send).toHaveBeenCalledOnce();
      expect(persistentA.webContents.send).toHaveBeenCalledOnce();
      expect(persistentB.webContents.send).toHaveBeenCalledOnce();

      privateOwner.webContents.emit('destroyed');
      expect(windowContextRegistry.getBrowserWindowsForProfile(profileContext1.id)).not.toContain(privateOwner.owner);
      deliver(privatePartition);
      expect(privateOwner.webContents.send).toHaveBeenCalledOnce();
      expect(persistentA.webContents.send).toHaveBeenCalledOnce();
      expect(persistentB.webContents.send).toHaveBeenCalledOnce();
    });

    it('rejects missing browser context and same-profile cross-partition commands at IPC', async () => {
      const sender = new EventEmitter() as any;
      const frame = { isDestroyed: () => false, parent: null };
      sender.id = 991;
      sender.mainFrame = frame;
      sender.isDestroyed = () => false;
      const ownerWindow = { id: 991, webContents: sender, isDestroyed: () => false } as any;
      windowContextRegistry.bindWindow(ownerWindow, profileContext1);

      const invocation = { sender, senderFrame: frame };
      const queryHandler = handleMap.get('download-query');
      const commandHandler = handleMap.get('download-command');
      expect(queryHandler).toBeDefined();
      expect(commandHandler).toBeDefined();
      windowContextRegistry.clear();
      await expect(queryHandler!(invocation)).resolves.toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });

      windowContextRegistry.bindWindow(ownerWindow, profileContext1);
      (coordinator as any).activeRuntimes.set('dl-partition-target', {
        record: {
          id: 'dl-partition-target',
          profileId: profileContext1.id,
          partition: profileContext1.partition,
          isPrivate: false,
          url: 'https://example.com/partition-target.pdf',
          origin: 'https://example.com',
          filename: 'partition-target.pdf',
          savePath: path.join(tmpDir, 'partition-target.pdf'),
          totalBytes: 10,
          receivedBytes: 0,
          state: 'progressing',
          dangerType: 'safe',
          startTime: Date.now(),
          paused: false,
          canResume: true,
        },
      });
      const sameProfileOtherPartition = { ...profileContext1, partition: 'persist:other-partition' };
      const otherWindow = { id: 992, webContents: new EventEmitter() as any, isDestroyed: () => false } as any;
      otherWindow.webContents.id = 992;
      otherWindow.webContents.isDestroyed = () => false;
      otherWindow.webContents.once = vi.fn();
      const otherFrame = { isDestroyed: () => false, parent: null };
      otherWindow.webContents.mainFrame = otherFrame;
      windowContextRegistry.bindWindow(otherWindow, sameProfileOtherPartition);

      await expect(commandHandler!({ sender: otherWindow.webContents, senderFrame: otherFrame }, {
        id: 'dl-partition-target', command: 'cancel',
      })).resolves.toMatchObject({ success: false, error: 'Access denied: ProfileContext mismatch' });
    });

    it('denies command execution when caller profile context does not match item profile', async () => {
      const otherProfile = createProfileContext(
        {
          id: 'profile-other-999',
          name: 'Other Profile',
          status: 'active',
          schemaVersion: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        'persist:other',
        false
      );

      // Test 1: Cross-profile query isolation
      const resStored = await coordinator.executeCommand('dl-target-item', 'remove-history', otherProfile);
      expect(resStored.success).toBe(false);

      // Test 2: Active runtime context mismatch
      (coordinator as any).activeRuntimes.set('dl-active-target', {
        record: {
          id: 'dl-active-target',
          profileId: profileContext1.id,
          isPrivate: false,
          url: 'https://example.com/secret2.pdf',
          origin: 'https://example.com',
          filename: 'secret2.pdf',
          savePath: path.join(tmpDir, 'secret2.pdf'),
          totalBytes: 500,
          receivedBytes: 250,
          state: 'progressing',
          dangerType: 'safe',
          startTime: Date.now(),
          paused: false,
          canResume: true,
        },
      });

      const resActive = await coordinator.executeCommand('dl-active-target', 'cancel', otherProfile);
      expect(resActive.success).toBe(false);
      expect(resActive.error).toContain('Access denied');
    });
  });
});

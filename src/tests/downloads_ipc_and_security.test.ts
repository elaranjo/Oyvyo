import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DownloadCoordinator } from '../downloads/download_coordinator';
import { registerDownloadIpc } from '../downloads/download_ipc';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { registerDownloadsStoreManifest } from '../downloads/download_store';
import { createProfileContext } from '../profiles/schemas';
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

      const res = await coordinator.queryDownloads({ limit: 5, offset: 0 }, profileContext1);
      expect(res.items.length).toBe(5);
      expect(res.totalCount).toBe(15);
      expect(res.hasMore).toBe(true);

      const searchRes = await coordinator.queryDownloads({ search: 'file-1' }, profileContext1);
      expect(searchRes.items.length).toBeGreaterThan(0);
      for (const itm of searchRes.items) {
        expect(itm.filename).toContain('file-1');
      }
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

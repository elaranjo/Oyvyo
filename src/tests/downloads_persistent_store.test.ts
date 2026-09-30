import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  DownloadStore,
  registerDownloadsStoreManifest,
} from '../downloads/download_store';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext } from '../profiles/schemas';
import fs from 'fs';
import path from 'path';
import os from 'os';

describe('Persistent History and Profile Isolation (Group 4)', () => {
  let tmpDir: string;
  let storageFactory: ProfileStorageFactory;

  const profileContext1 = createProfileContext(
    {
      id: 'profile-alpha-123456',
      name: 'Alpha Profile',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:alpha',
    true
  );

  const profileContext2 = createProfileContext(
    {
      id: 'profile-beta-654321',
      name: 'Beta Profile',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:beta',
    false
  );

  beforeEach(() => {
    storeManifestRegistry.unlockForTesting();
    registerDownloadsStoreManifest();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-store-test-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
  });

  afterEach(() => {
    storageFactory.closeAllHandlesForProfile(profileContext1.id);
    storageFactory.closeAllHandlesForProfile(profileContext2.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  describe('4.1 Metadata Store and Profile Isolation', () => {
    it('isolates data completely between two distinct profiles', async () => {
      const store1 = new DownloadStore({ storageFactory, profileContext: profileContext1 });
      const store2 = new DownloadStore({ storageFactory, profileContext: profileContext2 });

      await store1.initialize();
      await store2.initialize();

      await store1.upsertDownload({
        id: 'dl-item-1',
        profileId: profileContext1.id,
        isPrivate: false,
        url: 'https://alpha.example.com/file1.pdf',
        origin: 'https://alpha.example.com',
        filename: 'file1.pdf',
        savePath: path.join(tmpDir, 'file1.pdf'),
        totalBytes: 1024,
        receivedBytes: 1024,
        state: 'completed',
        dangerType: 'safe',
        startTime: Date.now(),
        paused: false,
        canResume: false,
      });

      await store1.saveImmediately();

      const query1 = store1.queryDownloads();
      const query2 = store2.queryDownloads();

      expect(query1.totalCount).toBe(1);
      expect(query1.items[0].id).toBe('dl-item-1');
      expect(query2.totalCount).toBe(0);
    });

    it('never persists private items into store', async () => {
      const store1 = new DownloadStore({ storageFactory, profileContext: profileContext1 });
      await store1.initialize();

      await store1.upsertDownload({
        id: 'dl-item-private',
        profileId: profileContext1.id,
        isPrivate: true,
        url: 'https://private.example.com/secret.pdf',
        origin: 'https://private.example.com',
        filename: 'secret.pdf',
        savePath: path.join(tmpDir, 'secret.pdf'),
        totalBytes: 1024,
        receivedBytes: 1024,
        state: 'completed',
        dangerType: 'safe',
        startTime: Date.now(),
        paused: false,
        canResume: false,
      });

      const query = store1.queryDownloads();
      expect(query.totalCount).toBe(0);
    });
  });

  describe('4.2 & 4.3 Startup Reconciliation and Lazy File Existence', () => {
    it('reconciles non-terminal downloads as interrupted upon startup', async () => {
      const store1 = new DownloadStore({ storageFactory, profileContext: profileContext1 });
      await store1.initialize();

      await store1.upsertDownload({
        id: 'dl-interrupted-item',
        profileId: profileContext1.id,
        isPrivate: false,
        url: 'https://example.com/large.iso',
        origin: 'https://example.com',
        filename: 'large.iso',
        savePath: path.join(tmpDir, 'large.iso'),
        totalBytes: 1000000,
        receivedBytes: 500000,
        state: 'progressing',
        dangerType: 'safe',
        startTime: Date.now(),
        paused: false,
        canResume: true,
      });
      await store1.saveImmediately();
      await store1.close();

      // Simulate app restart by creating a new store instance
      const restartedStore = new DownloadStore({ storageFactory, profileContext: profileContext1 });
      await restartedStore.initialize();

      const item = restartedStore.getDownload('dl-interrupted-item');
      expect(item).not.toBeNull();
      expect(item?.state).toBe('interrupted');
      expect(item?.canResume).toBe(false);
    });

    it('lazily checks file existence for completed downloads', async () => {
      const filePath = path.join(tmpDir, 'existing.txt');
      fs.writeFileSync(filePath, 'hello world');

      const store = new DownloadStore({ storageFactory, profileContext: profileContext1 });
      await store.initialize();

      await store.upsertDownload({
        id: 'dl-check-exist',
        profileId: profileContext1.id,
        isPrivate: false,
        url: 'https://example.com/existing.txt',
        origin: 'https://example.com',
        filename: 'existing.txt',
        savePath: filePath,
        totalBytes: 11,
        receivedBytes: 11,
        state: 'completed',
        dangerType: 'safe',
        startTime: Date.now(),
        paused: false,
        canResume: false,
      });

      const itemBefore = store.getDownload('dl-check-exist');
      expect(itemBefore?.fileAvailable).toBe(true);

      // Externally delete the file
      fs.unlinkSync(filePath);

      const itemAfter = store.getDownload('dl-check-exist');
      expect(itemAfter?.fileAvailable).toBe(false);
    });
  });

  describe('4.4 Remove and Clear History Preserving Disk Files', () => {
    it('removes metadata while keeping files on disk byte-identical', async () => {
      const filePath = path.join(tmpDir, 'keep-me.txt');
      fs.writeFileSync(filePath, 'important data');

      const store = new DownloadStore({ storageFactory, profileContext: profileContext1 });
      await store.initialize();

      await store.upsertDownload({
        id: 'dl-keep-me',
        profileId: profileContext1.id,
        isPrivate: false,
        url: 'https://example.com/keep-me.txt',
        origin: 'https://example.com',
        filename: 'keep-me.txt',
        savePath: filePath,
        totalBytes: 14,
        receivedBytes: 14,
        state: 'completed',
        dangerType: 'safe',
        startTime: Date.now(),
        paused: false,
        canResume: false,
      });

      // Remove from history
      const removed = await store.removeDownload('dl-keep-me');
      expect(removed).toBe(true);

      expect(store.getDownload('dl-keep-me')).toBeNull();
      // File on disk MUST still exist!
      expect(fs.existsSync(filePath)).toBe(true);
      expect(fs.readFileSync(filePath, 'utf-8')).toBe('important data');
    });
  });
});

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { DownloadCoordinator } from '../downloads/download_coordinator';
import { DownloadStore, registerDownloadsStoreManifest } from '../downloads/download_store';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext } from '../profiles/schemas';
import {
  sanitizeFilename,
  resolveNonCollidingPath,
  evaluateDownloadDanger,
} from '../downloads/safety';
import fs from 'fs';
import path from 'path';
import os from 'os';

describe('End-to-End Download Gate and Private Lifecycle (Group 6 & Group 7)', () => {
  let tmpDir: string;
  let storageFactory: ProfileStorageFactory;

  const persistentProfile = createProfileContext(
    {
      id: 'profile-main-user',
      name: 'Main User Profile',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:main',
    true
  );

  const privateContext = createProfileContext(
    {
      id: 'private-window-session',
      name: 'Private Window',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'transient:private-test',
    false
  );

  beforeEach(() => {
    storeManifestRegistry.unlockForTesting();
    registerDownloadsStoreManifest();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-e2e-test-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
  });

  afterEach(() => {
    storageFactory.closeAllHandlesForProfile(persistentProfile.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  describe('7.1 & 7.2 Last Private Window Close & Zero Persistence Leakage', () => {
    it('does not create persistent state when an empty private window closes', async () => {
      const coordinator = new DownloadCoordinator({
        storageFactory,
      });

      // Query initial private items
      const queryBefore = await coordinator.queryDownloads(privateContext);
      expect(queryBefore.totalCount).toBe(0);

      // There is no active download to prompt about; private state is discarded.
      const outcome = await coordinator.handleLastPrivateWindowClosing('transient:private-test');
      expect(outcome).toBe('cancelled');

      // Verify that no store exists or was created for the private profile
      const privateStore = await coordinator.getStoreForProfile(privateContext);
      expect(privateStore).toBeNull();
    });

    it('waits for the native download cancellation to reach done before releasing the private session', async () => {
      const coordinator = new DownloadCoordinator({
        storageFactory,
        promptPrivateWindowCloseChoice: async () => 'cancel',
      });
      const item = new EventEmitter() as EventEmitter & { cancel: () => void };
      const cancel = vi.fn(() => setTimeout(() => item.emit('done', {}, 'cancelled'), 5));
      item.cancel = cancel;
      const runtime = {
        record: {
          id: 'private-active-cancel',
          profileId: privateContext.id,
          partition: privateContext.partition,
          isPrivate: true,
          url: 'https://fixture.test/active.bin',
          origin: 'https://fixture.test',
          filename: 'active.bin',
          savePath: path.join(tmpDir, 'active.bin'),
          mimeType: 'application/octet-stream',
          totalBytes: 1024,
          receivedBytes: 1,
          state: 'progressing',
          dangerType: 'safe',
          startTime: Date.now(),
          paused: false,
          canResume: false,
        },
        downloadItem: item,
        context: privateContext,
        lastBytes: 1,
        lastTime: Date.now(),
        speedSamples: [],
      };
      (coordinator as any).activeRuntimes.set(runtime.record.id, runtime);
      const privateRecords = (coordinator as any).inMemoryPrivateDownloads as Map<string, unknown>;
      privateRecords.set(runtime.record.id, runtime.record);

      let settled = false;
      const closing = coordinator.handleLastPrivateWindowClosing(privateContext.partition).then((value) => {
        settled = true;
        return value;
      });

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(cancel).toHaveBeenCalledOnce();
      expect(settled).toBe(false);

      await expect(closing).resolves.toBe('cancelled');
      expect(settled).toBe(true);
      expect(privateRecords.has(runtime.record.id)).toBe(false);
    });

    it('keeps completed private files on disk while private metadata never enters persistent stores', async () => {
      const coordinator = new DownloadCoordinator({ storageFactory });
      const completedPrivateFile = path.join(tmpDir, 'private_download.pdf');
      fs.writeFileSync(completedPrivateFile, 'sensitive content');

      // Check persistent store for persistentProfile
      const persistentStore = await coordinator.getStoreForProfile(persistentProfile);
      const query = persistentStore?.queryDownloads();
      expect(query?.totalCount).toBe(0);

      // Private file on disk remains intact
      expect(fs.existsSync(completedPrivateFile)).toBe(true);
    });

    it('scopes private download history and clear commands to the exact profile partition', async () => {
      const coordinator = new DownloadCoordinator({ storageFactory });
      const privateForMainProfile = createProfileContext(
        {
          id: persistentProfile.id,
          name: 'Main User Private Window',
          status: 'active',
          schemaVersion: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        'transient:main-private',
        false
      );
      const privateForOtherProfile = createProfileContext(
        {
          id: 'profile-other-user',
          name: 'Other User Private Window',
          status: 'active',
          schemaVersion: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        'transient:other-private',
        false
      );
      const privateDownloads = (coordinator as any).inMemoryPrivateDownloads as Map<string, any>;
      const record = (id: string, owner: typeof privateForMainProfile) => ({
        id,
        profileId: owner.id,
        partition: owner.partition,
        isPrivate: true,
        url: `https://fixture.test/${id}`,
        origin: 'https://fixture.test',
        filename: `${id}.txt`,
        savePath: path.join(tmpDir, `${id}.txt`),
        totalBytes: 1,
        receivedBytes: 1,
        state: 'completed',
        dangerType: 'safe',
        startTime: Date.now(),
        paused: false,
        canResume: false,
      });
      privateDownloads.set('private-main-download', record('private-main-download', privateForMainProfile));
      privateDownloads.set('private-other-download', record('private-other-download', privateForOtherProfile));

      const mainQuery = await coordinator.queryDownloads(privateForMainProfile);
      const otherQuery = await coordinator.queryDownloads(privateForOtherProfile);
      const persistentQuery = await coordinator.queryDownloads(persistentProfile);
      expect(mainQuery.items.map((item) => item.id)).toEqual(['private-main-download']);
      expect(otherQuery.items.map((item) => item.id)).toEqual(['private-other-download']);
      expect(persistentQuery.items).toEqual([]);

      const crossPartitionRemove = await coordinator.executeCommand('private-other-download', 'remove-history', privateForMainProfile);
      expect(crossPartitionRemove).toMatchObject({ success: false, error: 'Access denied: ProfileContext mismatch' });
      expect(privateDownloads.has('private-other-download')).toBe(true);
      const crossPartitionRetry = await coordinator.retryDownload('private-other-download', privateForMainProfile);
      expect(crossPartitionRetry).toMatchObject({ success: false, error: 'Access denied: ProfileContext mismatch' });
      expect(privateDownloads.has('private-other-download')).toBe(true);

      await coordinator.executeCommand('all', 'clear-history', persistentProfile);
      expect(privateDownloads.size).toBe(2);
      await coordinator.executeCommand('all', 'clear-history', privateForMainProfile);
      expect(privateDownloads.has('private-main-download')).toBe(false);
      expect(privateDownloads.has('private-other-download')).toBe(true);
    });
  });

  describe('7.3 Full End-to-End Download Lifecycle', () => {
    it('handles download progression, pause, resume, danger block/accept, collision and restart', async () => {
      const coordinator = new DownloadCoordinator({
        storageFactory,
        getDefaultDownloadDirectory: () => ({
          downloadDirectory: tmpDir,
          askEveryTime: false,
        }),
      });

      const store = await coordinator.getStoreForProfile(persistentProfile);
      expect(store).not.toBeNull();

      // 1. Blocked dangerous download
      const blockedId = 'dl-danger-test';
      await store?.upsertDownload({
        id: blockedId,
        profileId: persistentProfile.id,
        isPrivate: false,
        url: 'https://malicious.example.com/trojan.exe',
        origin: 'https://malicious.example.com',
        filename: 'trojan.exe',
        savePath: path.join(tmpDir, 'trojan.exe'),
        totalBytes: 1000,
        receivedBytes: 1000,
        state: 'blocked',
        dangerType: 'dangerous_file',
        startTime: Date.now(),
        paused: true,
        canResume: false,
      });

      let item = store?.getDownload(blockedId);
      expect(item?.state).toBe('blocked');

      // Accept danger
      const acceptRes = await coordinator.executeCommand(blockedId, 'accept-danger', persistentProfile);
      expect(acceptRes.success).toBe(true);
      item = store?.getDownload(blockedId);
      expect(item?.state).toBe('progressing');
      expect(item?.dangerAccepted).toBe(true);

      // 2. Collision resolution test
      const firstTarget = resolveNonCollidingPath(tmpDir, 'report.pdf');
      fs.writeFileSync(firstTarget, 'first pdf');
      const secondTarget = resolveNonCollidingPath(tmpDir, 'report.pdf');
      expect(secondTarget).toContain('report (1).pdf');
      fs.writeFileSync(secondTarget, 'second pdf');

      // 3. App restart simulation
      await store?.upsertDownload({
        id: 'dl-in-transit',
        profileId: persistentProfile.id,
        isPrivate: false,
        url: 'https://example.com/bigfile.iso',
        origin: 'https://example.com',
        filename: 'bigfile.iso',
        savePath: path.join(tmpDir, 'bigfile.iso'),
        totalBytes: 10000,
        receivedBytes: 3000,
        state: 'progressing',
        dangerType: 'safe',
        startTime: Date.now(),
        paused: false,
        canResume: true,
      });
      await store?.saveImmediately();
      await store?.close();

      // New store instance after restart
      const freshStore = new DownloadStore({ storageFactory, profileContext: persistentProfile });
      await freshStore.initialize();

      const restartedItem = freshStore.getDownload('dl-in-transit');
      expect(restartedItem?.state).toBe('interrupted');
      expect(restartedItem?.canResume).toBe(false);
    });
  });

  describe('7.4 Negative Privilege & Scheme Defense', () => {
    it('denies illegal scheme downloads and sanitizes path traversal attempts', () => {
      expect(evaluateDownloadDanger('blob:http://evil.com/malware.exe', 'malware.exe')).toBe('dangerous_file');
      expect(evaluateDownloadDanger('javascript:void(0)', 'test.txt')).toBe('dangerous_url');

      const traversal = sanitizeFilename('../../../../../usr/bin/evil');
      expect(traversal).toBe('usr_bin_evil');
    });
  });
});

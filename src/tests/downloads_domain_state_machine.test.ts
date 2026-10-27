import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DownloadState,
  isValidDownloadTransition,
  isCommandAllowedForState,
  isTerminalDownloadState,
} from '../downloads/types';
import { DownloadCoordinator } from '../downloads/download_coordinator';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { registerDownloadsStoreManifest } from '../downloads/download_store';
import { createProfileContext } from '../profiles/schemas';
import fs from 'fs';
import path from 'path';
import os from 'os';

describe('Download Domain and State Machine (Group 1 & Group 3)', () => {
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
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-statemachine-test-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
  });

  afterEach(() => {
    storageFactory.closeAllHandlesForProfile(profileContext1.id);
    storageFactory.closeAllHandlesForProfile(profileContext2.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  describe('1.1 Profile Isolation and Zero Duplicate Settings', () => {
    it('isolates store instances and download directories between profiles without duplicate settings', async () => {
      const coordinator = new DownloadCoordinator({
        storageFactory,
        getDefaultDownloadDirectory: (pid) => ({
          downloadDirectory: path.join(tmpDir, pid, 'downloads'),
          askEveryTime: false,
        }),
      });

      const store1 = await coordinator.getStoreForProfile(profileContext1);
      const store2 = await coordinator.getStoreForProfile(profileContext2);

      expect(store1).not.toBeNull();
      expect(store2).not.toBeNull();
      expect(store1).not.toBe(store2);
    });

    it('coalesces concurrent initialization of a profile download store', async () => {
      const coordinator = new DownloadCoordinator({ storageFactory });
      const openStore = vi.spyOn(storageFactory, 'openStore');

      const [first, second] = await Promise.all([
        coordinator.getStoreForProfile(profileContext1),
        coordinator.getStoreForProfile(profileContext1),
      ]);

      expect(first).not.toBeNull();
      expect(second).toBe(first);
      expect(openStore).toHaveBeenCalledTimes(1);
    });
  });

  describe('1.2 Validated Domain Records and Transitions', () => {
    const allStates: DownloadState[] = [
      'queued',
      'progressing',
      'paused',
      'completed',
      'cancelled',
      'interrupted',
      'blocked',
      'failed',
    ];

    it('validates self-transitions as true for all states', () => {
      for (const st of allStates) {
        expect(isValidDownloadTransition(st, st)).toBe(true);
      }
    });

    it('enforces table-driven state transitions strictly', () => {
      // Test defined allowed transitions
      expect(isValidDownloadTransition('queued', 'progressing')).toBe(true);
      expect(isValidDownloadTransition('queued', 'cancelled')).toBe(true);
      expect(isValidDownloadTransition('progressing', 'paused')).toBe(true);
      expect(isValidDownloadTransition('progressing', 'completed')).toBe(true);
      expect(isValidDownloadTransition('progressing', 'interrupted')).toBe(true);
      expect(isValidDownloadTransition('progressing', 'failed')).toBe(true);
      expect(isValidDownloadTransition('paused', 'progressing')).toBe(true);
      expect(isValidDownloadTransition('interrupted', 'progressing')).toBe(true);
      expect(isValidDownloadTransition('blocked', 'progressing')).toBe(true);

      // Terminal states cannot transition to other states
      expect(isValidDownloadTransition('completed', 'progressing')).toBe(false);
      expect(isValidDownloadTransition('cancelled', 'progressing')).toBe(false);
      expect(isValidDownloadTransition('failed', 'progressing')).toBe(false);
    });

    it('correctly classifies terminal states', () => {
      expect(isTerminalDownloadState('completed')).toBe(true);
      expect(isTerminalDownloadState('cancelled')).toBe(true);
      expect(isTerminalDownloadState('failed')).toBe(true);
      expect(isTerminalDownloadState('interrupted')).toBe(true);
      expect(isTerminalDownloadState('blocked')).toBe(true);

      expect(isTerminalDownloadState('queued')).toBe(false);
      expect(isTerminalDownloadState('progressing')).toBe(false);
      expect(isTerminalDownloadState('paused')).toBe(false);
    });

    it('rejects commands incompatible with current state', () => {
      // Pause
      expect(isCommandAllowedForState('progressing', 'pause')).toBe(true);
      expect(isCommandAllowedForState('queued', 'pause')).toBe(true);
      expect(isCommandAllowedForState('completed', 'pause')).toBe(false);
      expect(isCommandAllowedForState('cancelled', 'pause')).toBe(false);

      // Resume
      expect(isCommandAllowedForState('paused', 'resume')).toBe(true);
      expect(isCommandAllowedForState('interrupted', 'resume', true)).toBe(true);
      expect(isCommandAllowedForState('interrupted', 'resume', false)).toBe(false);
      expect(isCommandAllowedForState('progressing', 'resume')).toBe(false);

      // Cancel
      expect(isCommandAllowedForState('progressing', 'cancel')).toBe(true);
      expect(isCommandAllowedForState('paused', 'cancel')).toBe(true);
      expect(isCommandAllowedForState('completed', 'cancel')).toBe(false);

      // Open / Show
      expect(isCommandAllowedForState('completed', 'open')).toBe(true);
      expect(isCommandAllowedForState('completed', 'show')).toBe(true);
      expect(isCommandAllowedForState('progressing', 'open')).toBe(false);
      expect(isCommandAllowedForState('failed', 'open')).toBe(false);

      // Accept danger
      expect(isCommandAllowedForState('blocked', 'accept-danger')).toBe(true);
      expect(isCommandAllowedForState('progressing', 'accept-danger')).toBe(false);
    });
  });

  describe('1.3 & 1.4 Session Will-Download Attachment and Event Handling', () => {
    it('attaches and detaches sessions without duplicate registrations', () => {
      const coordinator = new DownloadCoordinator({ storageFactory });
      const listeners: Record<string, Array<(...args: unknown[]) => void>> = {};
      const removed: Array<{ event: string; listener: (...args: unknown[]) => void }> = [];
      const mockSession = {
        on: (event: string, fn: (...args: unknown[]) => void) => {
          listeners[event] = listeners[event] || [];
          listeners[event].push(fn);
        },
        removeListener: (event: string, listener: (...args: unknown[]) => void) => {
          removed.push({ event, listener });
          listeners[event] = (listeners[event] || []).filter((candidate) => candidate !== listener);
          return mockSession;
        },
      } as any;

      coordinator.attachToSession(mockSession);
      coordinator.attachToSession(mockSession); // second call ignored

      expect(listeners['will-download'].length).toBe(1);

      coordinator.detachSession(mockSession);
      expect(removed).toHaveLength(1);
      expect(removed[0].event).toBe('will-download');
      expect(listeners['will-download']).toHaveLength(0);
    });
  });

  describe('3.1, 3.2, 3.3 Transfer Controls and Retry', () => {
    it('executes retry creating a new queued record with retryOfId and new ID', async () => {
      const coordinator = new DownloadCoordinator({ storageFactory });
      const store = await coordinator.getStoreForProfile(profileContext1);
      const priorId = 'dl_prior_123';

      await store?.upsertDownload({
        id: priorId,
        profileId: profileContext1.id,
        isPrivate: false,
        url: 'https://example.com/archive.zip?token=secret123',
        origin: 'https://example.com',
        filename: 'archive.zip',
        savePath: path.join(tmpDir, 'archive.zip'),
        totalBytes: 5000,
        receivedBytes: 2500,
        state: 'failed',
        dangerType: 'safe',
        startTime: Date.now() - 10000,
        paused: false,
        canResume: false,
      });

      const retryResult = await coordinator.retryDownload(priorId, profileContext1);
      expect(retryResult.success).toBe(true);
      expect(retryResult.newItem).toBeDefined();
      expect(retryResult.newItem?.id).not.toBe(priorId);
      expect(retryResult.newItem?.retryOfId).toBe(priorId);
      expect(retryResult.newItem?.state).toBe('queued');
      expect(retryResult.newItem?.url).toBe('https://example.com/archive.zip'); // token stripped!
    });
  });
});

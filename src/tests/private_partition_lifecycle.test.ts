import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrivateWindowCoordinator } from '../security/private_window/private_window_coordinator';
import { SitePermissionStore } from '../permissions/permission_store';

describe('Private Partition Lifecycle & Security Isolation (Group 6)', () => {
  let coordinator: PrivateWindowCoordinator;
  let permissionStore: SitePermissionStore;

  beforeEach(() => {
    permissionStore = new SitePermissionStore();
    coordinator = new PrivateWindowCoordinator({
      permissionStore,
    });
  });

  describe('Partition Isolation and Ephemeral Lifecycle', () => {
    it('creates an ephemeral private partition separate from default partition', () => {
      const p1 = coordinator.getOrCreatePrivatePartition();
      expect(p1.startsWith('private:session-')).toBe(true);
      expect(coordinator.getCurrentPartition()).toBe(p1);
    });

    it('isolates temporary in-memory permissions within the private lifecycle', async () => {
      const partition = coordinator.getOrCreatePrivatePartition();
      await permissionStore.setDecision(partition, 'https://secret.com', 'camera', 'allow-always');

      expect(await permissionStore.getDecision(partition, 'https://secret.com', 'camera')).toBe('allow-always');
      expect(await permissionStore.getDecision('default', 'https://secret.com', 'camera')).toBeNull();

      // Teardown
      await coordinator.teardownPrivateSession();
      expect(coordinator.getCurrentPartition()).toBeNull();

      // Next session receives a brand new partition
      const p2 = coordinator.getOrCreatePrivatePartition();
      expect(p2).not.toBe(partition);
      expect(await permissionStore.getDecision(p2, 'https://secret.com', 'camera')).toBeNull();
    });

    it('rejects common windows from accessing or querying private partition', () => {
      const privPartition = coordinator.getOrCreatePrivatePartition();
      const commonSender = { id: 1 };
      
      expect(coordinator.isAuthorizedForPrivatePartition(commonSender, privPartition)).toBe(false);
      expect(coordinator.isAuthorizedForPrivatePartition(commonSender, 'default')).toBe(true);
    });
  });

  describe('Download Closure Flow: Cancel vs Continue', () => {
    it('cancels active private downloads and tears down session when chosen', async () => {
      coordinator.getOrCreatePrivatePartition();
      coordinator.registerPrivateDownload({
        id: 'dl-1',
        url: 'https://files.com/doc.pdf',
        filename: 'doc.pdf',
        savePath: '/tmp/doc.pdf',
        state: 'progressing',
      });

      expect(coordinator.getActiveDownloadsCount()).toBe(1);

      coordinator.cancelAllActiveDownloads();
      expect(coordinator.getActiveDownloadsCount()).toBe(0);

      await coordinator.teardownPrivateSession();
      expect(coordinator.getCurrentPartition()).toBeNull();
    });

    it('supports transient host mode until last download finishes then tears down', async () => {
      coordinator.getOrCreatePrivatePartition();
      coordinator.registerPrivateDownload({
        id: 'dl-2',
        url: 'https://files.com/video.mp4',
        filename: 'video.mp4',
        savePath: '/tmp/video.mp4',
        state: 'progressing',
      });

      // User chose 'continue'
      (coordinator as any).isTransientHost = true;
      expect(coordinator.isTransientHostActive()).toBe(true);

      // Rejects new downloads in transient host
      expect(() => {
        coordinator.registerPrivateDownload({
          id: 'dl-3',
          url: 'https://files.com/other.zip',
          filename: 'other.zip',
          savePath: '/tmp/other.zip',
          state: 'progressing',
        });
      }).toThrow();

      // Download finishes
      coordinator.updateDownloadState('dl-2', 'completed');
      expect(coordinator.getActiveDownloadsCount()).toBe(0);
      expect(coordinator.getCurrentPartition()).toBeNull();
      expect(coordinator.isTransientHostActive()).toBe(false);
    });
  });
});

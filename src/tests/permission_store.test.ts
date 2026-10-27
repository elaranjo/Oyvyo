import { describe, it, expect, beforeEach } from 'vitest';
import { SitePermissionStore } from '../permissions/permission_store';

describe('SitePermissionStore (Group 3)', () => {
  let store: SitePermissionStore;

  beforeEach(() => {
    store = new SitePermissionStore();
  });

  describe('Persistent & Transient Decisions', () => {
    it('sets and retrieves persistent allow-always decisions', async () => {
      await store.setDecision('default', 'https://example.com', 'camera', 'allow-always');
      const decision = await store.getDecision('default', 'https://example.com', 'camera');
      expect(decision).toBe('allow-always');
    });

    it('sets and retrieves persistent deny decisions', async () => {
      await store.setDecision('default', 'https://example.com', 'geolocation', 'deny');
      const decision = await store.getDecision('default', 'https://example.com', 'geolocation');
      expect(decision).toBe('deny');
    });

    it('enforces strict key isolation across subdomains, ports, and schemes', async () => {
      await store.setDecision('default', 'https://example.com', 'camera', 'allow-always');
      await store.setDecision('default', 'https://sub.example.com', 'camera', 'deny');
      await store.setDecision('default', 'https://example.com:8443', 'camera', 'deny');
      await store.setDecision('default', 'http://example.com', 'camera', 'deny');

      expect(await store.getDecision('default', 'https://example.com', 'camera')).toBe('allow-always');
      expect(await store.getDecision('default', 'https://sub.example.com', 'camera')).toBe('deny');
      expect(await store.getDecision('default', 'https://example.com:8443', 'camera')).toBe('deny');
      expect(await store.getDecision('default', 'http://example.com', 'camera')).toBe('deny');
    });

    it('isolates the same origin across persistent profile partitions', async () => {
      await store.setDecision('persist:profile-alpha', 'https://example.com', 'camera', 'allow-always');
      await store.setDecision('persist:profile-beta', 'https://example.com', 'camera', 'deny');

      expect(await store.getDecision('persist:profile-alpha', 'https://example.com', 'camera')).toBe('allow-always');
      expect(await store.getDecision('persist:profile-beta', 'https://example.com', 'camera')).toBe('deny');
      expect((await store.listDecisions('persist:profile-alpha')).map((record) => record.decision)).toEqual(['allow-always']);
      expect((await store.listDecisions('persist:profile-beta')).map((record) => record.decision)).toEqual(['deny']);
    });

    it('handles transient allow-once grants and clears them for a tab', async () => {
      await store.setDecision('default', 'https://meet.jit.si', 'microphone', 'allow-once', 'tab-1');
      
      // tab-1 sees allow-once
      expect(await store.getDecision('default', 'https://meet.jit.si', 'microphone', 'tab-1')).toBe('allow-once');
      // tab-2 does not see tab-1's grant
      expect(await store.getDecision('default', 'https://meet.jit.si', 'microphone', 'tab-2')).toBeNull();
      // Another profile partition does not inherit the transient grant.
      expect(await store.getDecision('persist:profile-beta', 'https://meet.jit.si', 'microphone', 'tab-1')).toBeNull();

      // Clear tab-1
      store.clearTransientGrantsForTab('tab-1');
      expect(await store.getDecision('default', 'https://meet.jit.si', 'microphone', 'tab-1')).toBeNull();
    });

    it('revokes persistent and transient decisions cleanly', async () => {
      await store.setDecision('default', 'https://test.com', 'notifications', 'allow-always');
      await store.setDecision('default', 'https://test.com', 'notifications', 'allow-once', 'tab-1');

      const revoked = await store.revokeDecision('default', 'https://test.com', 'notifications');
      expect(revoked).toBe(true);

      expect(await store.getDecision('default', 'https://test.com', 'notifications')).toBeNull();
      expect(await store.getDecision('default', 'https://test.com', 'notifications', 'tab-1')).toBeNull();
    });

    it('lists decisions filtered by partition and optional origin', async () => {
      await store.setDecision('default', 'https://alpha.org', 'camera', 'allow-always');
      await store.setDecision('default', 'https://alpha.org', 'microphone', 'deny');
      await store.setDecision('default', 'https://beta.org', 'geolocation', 'allow-always');

      const all = await store.listDecisions('default');
      expect(all.length).toBe(3);

      const alphaOnly = await store.listDecisions('default', 'https://alpha.org');
      expect(alphaOnly.length).toBe(2);
      expect(alphaOnly.map(r => r.capability).sort()).toEqual(['camera', 'microphone']);
    });
  });

  describe('Private Partition Isolation', () => {
    it('stores decisions in-memory for private partitions without touching common partition', async () => {
      const privatePartition = 'private:session-uuid-123';
      await store.setDecision(privatePartition, 'https://private-site.com', 'camera', 'allow-always');

      // Visible in private partition
      expect(await store.getDecision(privatePartition, 'https://private-site.com', 'camera')).toBe('allow-always');

      // Not visible in default partition
      expect(await store.getDecision('default', 'https://private-site.com', 'camera')).toBeNull();

      // Clear private partition upon session teardown
      store.clearPrivatePartition(privatePartition);
      expect(await store.getDecision(privatePartition, 'https://private-site.com', 'camera')).toBeNull();
    });
  });
});

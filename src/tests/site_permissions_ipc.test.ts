import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventEmitter } from 'events';
import { SitePermissionBroker } from '../permissions/permission_broker';
import { SitePermissionStore } from '../permissions/permission_store';
import { registerSitePermissionIpc } from '../permissions/permission_ipc';

const { handleMap, handleMock } = vi.hoisted(() => {
  const map = new Map<string, (event: any, payload: any) => Promise<any>>();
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
  return emitter;
}

describe('Site Permissions IPC (Group 4)', () => {
  let broker: SitePermissionBroker;
  let store: SitePermissionStore;
  let revokedStream: { origin: string; capability: string } | null = null;

  beforeEach(() => {
    store = new SitePermissionStore();
    broker = new SitePermissionBroker({ permissionStore: store });
    handleMap.clear();
    revokedStream = null;

    registerSitePermissionIpc({
      broker,
      getMainWindowWebContentsId: () => 10,
      onActiveStreamRevoked: (origin, capability) => {
        revokedStream = { origin, capability };
      },
    });
  });

  const validSender = makeMockSender(10);
  const rogueSender = makeMockSender(999);

  describe('Sender & Input Validation', () => {
    it('rejects calls from unauthorized sender webContents', async () => {
      const getHandler = handleMap.get('site-permission-get-for-origin');
      const res = await getHandler!({ sender: rogueSender }, { origin: 'https://example.com' });
      expect(res.success).toBe(false);
      expect(res.error).toBe('UNAUTHORIZED_SENDER');
    });

    it('rejects invalid or opaque origins', async () => {
      const getHandler = handleMap.get('site-permission-get-for-origin');
      const res = await getHandler!({ sender: validSender }, { origin: 'data:text/html,<h1>hi</h1>' });
      expect(res.success).toBe(false);
      expect(res.error).toBe('INVALID_ORIGIN');
    });

    it('rejects invalid partition strings', async () => {
      const getHandler = handleMap.get('site-permission-get-for-origin');
      const res = await getHandler!({ sender: validSender }, { origin: 'https://example.com', partition: '../../evil' });
      expect(res.success).toBe(false);
      expect(res.error).toBe('INVALID_PARTITION');
    });

    it('rejects unsupported capabilities on set and revoke', async () => {
      const setHandler = handleMap.get('site-permission-set-for-origin');
      const res = await setHandler!(
        { sender: validSender },
        { origin: 'https://example.com', capability: 'telepathy', decision: 'allow-always' }
      );
      expect(res.success).toBe(false);
      expect(res.error).toBe('UNSUPPORTED_CAPABILITY');
    });
  });

  describe('CRUD Operations over IPC', () => {
    it('sets, gets, and lists permissions for valid canonical origins', async () => {
      const setHandler = handleMap.get('site-permission-set-for-origin');
      const getHandler = handleMap.get('site-permission-get-for-origin');
      const listHandler = handleMap.get('site-permission-list-all');

      await setHandler!(
        { sender: validSender },
        { origin: 'https://my-app.com:8443/home', capability: 'camera', decision: 'allow-always' }
      );

      const getRes = await getHandler!(
        { sender: validSender },
        { origin: 'https://my-app.com:8443' }
      );
      expect(getRes.success).toBe(true);
      expect(getRes.permissions.length).toBe(1);
      expect(getRes.permissions[0].capability).toBe('camera');
      expect(getRes.permissions[0].decision).toBe('allow-always');

      const listRes = await listHandler!({ sender: validSender }, {});
      expect(listRes.success).toBe(true);
      expect(listRes.permissions.length).toBe(1);
    });

    it('revokes permissions and triggers active stream shutdown hook', async () => {
      const setHandler = handleMap.get('site-permission-set-for-origin');
      const revokeHandler = handleMap.get('site-permission-revoke');

      await setHandler!(
        { sender: validSender },
        { origin: 'https://meet.jit.si', capability: 'microphone', decision: 'allow-always' }
      );

      const revokeRes = await revokeHandler!(
        { sender: validSender },
        { origin: 'https://meet.jit.si', capability: 'microphone' }
      );

      expect(revokeRes.success).toBe(true);
      expect(revokedStream).toEqual({ origin: 'https://meet.jit.si', capability: 'microphone' });

      // Verify removed from store
      expect(await store.getDecision('default', 'https://meet.jit.si', 'microphone')).toBeNull();
    });

    it('resolves pending prompt requests over IPC', async () => {
      const resolveHandler = handleMap.get('site-permission-prompt-resolve');

      let resolvedDecision: any = null;
      (broker as any).pendingRequests.set('req-123', {
        id: 'req-123',
        origin: 'https://prompt-site.com',
        partition: 'default',
        capability: 'geolocation',
        resolve: (d: any) => { resolvedDecision = d; },
      });

      const res = await resolveHandler!(
        { sender: validSender },
        { requestId: 'req-123', decision: 'allow-always' }
      );

      expect(res.success).toBe(true);
      expect(resolvedDecision).toBe('allow-always');
      expect(await store.getDecision('default', 'https://prompt-site.com', 'geolocation')).toBe('allow-always');
    });
  });
});

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventEmitter } from 'events';
import { SitePermissionBroker } from '../permissions/permission_broker';
import { SitePermissionStore } from '../permissions/permission_store';
import { registerSitePermissionIpc } from '../permissions/permission_ipc';
import { windowContextRegistry } from '../profiles/window_context_registry';
import type { ProfileContext } from '../profiles/schemas';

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
  emitter.mainFrame = { isDestroyed: () => false, parent: null };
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
  let revokedStream: { origin: string; capability: string; partition: string } | null = null;
  const context = { id: 'profile_ipc_test', name: 'IPC', partition: 'default', isDefault: true, status: 'active' } as ProfileContext;
  let validSender: any;

  beforeEach(() => {
    store = new SitePermissionStore();
    broker = new SitePermissionBroker({ permissionStore: store });
    handleMap.clear();
    windowContextRegistry.clear();
    validSender = makeMockSender(10);
    const validWindow = { id: 10, webContents: validSender, isDestroyed: () => false } as any;
    windowContextRegistry.bindWindow(validWindow, context);
    revokedStream = null;

    registerSitePermissionIpc({
      broker,
      getMainWindowWebContentsId: () => 10,
      onActiveStreamRevoked: (origin, capability, partition) => {
        revokedStream = { origin, capability, partition };
      },
    });
  });

  const rogueSender = makeMockSender(999);
  const validEvent = () => ({ sender: validSender, senderFrame: validSender.mainFrame });

  describe('Sender & Input Validation', () => {
    it('rejects calls from unauthorized sender webContents', async () => {
      const getHandler = handleMap.get('site-permission-get-for-origin');
      const res = await getHandler!({ sender: rogueSender }, { origin: 'https://example.com' });
      expect(res.success).toBe(false);
      expect(res.error).toBe('UNAUTHORIZED_CONTEXT');
    });

    it('rejects subframe and destroyed-window permission callers', async () => {
      const getHandler = handleMap.get('site-permission-get-for-origin');
      const subframeResult = await getHandler!({
        sender: validSender,
        senderFrame: { isDestroyed: () => false, parent: validSender.mainFrame },
      }, { origin: 'https://example.com' });
      validSender.destroy();
      const destroyedResult = await getHandler!(validEvent(), { origin: 'https://example.com' });

      expect(subframeResult).toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
      expect(destroyedResult).toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
    });

    it('allows a registered secondary window only within its own profile partition', async () => {
      const profileContext = {
        ...context,
        id: 'profile_secondary_test',
        partition: 'persist:profile-secondary-test',
        isDefault: false,
      } as ProfileContext;
      const sender = makeMockSender(20);
      const ownerWindow = { id: 20, webContents: sender, isDestroyed: () => false } as any;
      windowContextRegistry.bindWindow(ownerWindow, profileContext);
      const setHandler = handleMap.get('site-permission-set-for-origin');
      const getHandler = handleMap.get('site-permission-get-for-origin');

      const setResult = await setHandler!({ sender, senderFrame: sender.mainFrame }, {
        origin: 'https://profile.example',
        capability: 'camera',
        decision: 'allow-always',
      });
      const profileResult = await getHandler!({ sender, senderFrame: sender.mainFrame }, {
        origin: 'https://profile.example',
      });
      const crossPartitionResult = await getHandler!({ sender, senderFrame: sender.mainFrame }, {
        origin: 'https://profile.example',
        partition: 'default',
      });

      expect(setResult.success).toBe(true);
      expect(profileResult.permissions[0].partition).toBe(profileContext.partition);
      expect(await store.getDecision('default', 'https://profile.example', 'camera')).toBeNull();
      expect(crossPartitionResult).toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
    });

    it('rejects invalid or opaque origins', async () => {
      const getHandler = handleMap.get('site-permission-get-for-origin');
      const res = await getHandler!(validEvent(), { origin: 'data:text/html,<h1>hi</h1>' });
      expect(res.success).toBe(false);
      expect(res.error).toBe('INVALID_ORIGIN');
    });

    it('rejects invalid partition strings', async () => {
      const getHandler = handleMap.get('site-permission-get-for-origin');
      const res = await getHandler!(validEvent(), { origin: 'https://example.com', partition: '../../evil' });
      expect(res.success).toBe(false);
      expect(res.error).toBe('UNAUTHORIZED_CONTEXT');
    });

    it('rejects unsupported capabilities on set and revoke', async () => {
      const setHandler = handleMap.get('site-permission-set-for-origin');
      const res = await setHandler!(
        validEvent(),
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
        validEvent(),
        { origin: 'https://my-app.com:8443/home', capability: 'camera', decision: 'allow-always' }
      );

      const getRes = await getHandler!(
        validEvent(),
        { origin: 'https://my-app.com:8443' }
      );
      expect(getRes.success).toBe(true);
      expect(getRes.permissions.length).toBe(1);
      expect(getRes.permissions[0].capability).toBe('camera');
      expect(getRes.permissions[0].decision).toBe('allow-always');

      const listRes = await listHandler!(validEvent(), {});
      expect(listRes.success).toBe(true);
      expect(listRes.permissions.length).toBe(1);
    });

    it('revokes permissions and triggers active stream shutdown hook', async () => {
      const setHandler = handleMap.get('site-permission-set-for-origin');
      const revokeHandler = handleMap.get('site-permission-revoke');

      await setHandler!(
        validEvent(),
        { origin: 'https://meet.jit.si', capability: 'microphone', decision: 'allow-always' }
      );

      const revokeRes = await revokeHandler!(
        validEvent(),
        { origin: 'https://meet.jit.si', capability: 'microphone' }
      );

      expect(revokeRes.success).toBe(true);
      expect(revokedStream).toEqual({ origin: 'https://meet.jit.si', capability: 'microphone', partition: 'default' });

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
        validEvent(),
        { requestId: 'req-123', decision: 'allow-always' }
      );

      expect(res.success).toBe(true);
      expect(resolvedDecision).toBe('allow-always');
      expect(await store.getDecision('default', 'https://prompt-site.com', 'geolocation')).toBe('allow-always');
    });

    it('rejects undeclared site permission payload keys before reaching the store', async () => {
      const setHandler = handleMap.get('site-permission-set-for-origin');
      const before = await store.listDecisions('default');
      const result = await setHandler!(validEvent(), {
        origin: 'https://untrusted.example',
        capability: 'camera',
        decision: 'allow-always',
        profileId: 'other-profile',
      });

      expect(result).toEqual({ success: false, error: 'INVALID_ARGUMENT' });
      expect(await store.listDecisions('default')).toEqual(before);
    });

    it('does not let a window in another profile resolve a permission prompt', async () => {
      const resolveHandler = handleMap.get('site-permission-prompt-resolve');
      const profileContext = {
        ...context,
        id: 'profile_prompt_test',
        partition: 'persist:profile-prompt-test',
        isDefault: false,
      } as ProfileContext;
      const sender = makeMockSender(21);
      const ownerWindow = { id: 21, webContents: sender, isDestroyed: () => false } as any;
      windowContextRegistry.bindWindow(ownerWindow, profileContext);
      let resolvedDecision: any = null;
      (broker as any).pendingRequests.set('req-profile-b', {
        id: 'req-profile-b',
        origin: 'https://profile-prompt.example',
        partition: profileContext.partition,
        capability: 'geolocation',
        resolve: (decision: any) => { resolvedDecision = decision; },
      });

      const fromDefault = await resolveHandler!(validEvent(), {
        requestId: 'req-profile-b',
        decision: 'allow-always',
      });
      const fromOwnerProfile = await resolveHandler!({ sender, senderFrame: sender.mainFrame }, {
        requestId: 'req-profile-b',
        decision: 'allow-always',
      });

      expect(fromDefault.success).toBe(false);
      expect(resolvedDecision).toBe('allow-always');
      expect(fromOwnerProfile.success).toBe(true);
      expect(await store.getDecision(profileContext.partition, 'https://profile-prompt.example', 'geolocation')).toBe('allow-always');
      expect(await store.getDecision('default', 'https://profile-prompt.example', 'geolocation')).toBeNull();
    });
  });

  it('discards permission query data when the owner closes during the store read', async () => {
    let complete!: (value: any[]) => void;
    const resultPromise = new Promise<any[]>((resolve) => { complete = resolve; });
    vi.spyOn(store, 'listDecisions').mockReturnValueOnce(resultPromise as any);
    const getHandler = handleMap.get('site-permission-get-for-origin')!;
    const pending = getHandler(validEvent(), { origin: 'https://race.example' });

    validSender.destroy();
    complete([]);

    await expect(pending).resolves.toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
  });
});

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'events';
import { ProfileIpcManager } from '../profiles/profile_ipc';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { createProfileContext, validateProfileMetadata, CURRENT_PROFILE_SCHEMA_VERSION } from '../profiles/schemas';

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

describe('Profile Foundation - ProfileIpcManager (Tasks 5.1, 5.2, 5.3, 5.4)', () => {
  let manager: ProfileIpcManager;

  const profileContext = createProfileContext(
    validateProfileMetadata({
      id: 'prof_ipc_test_user123',
      name: 'IPC User',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'active',
      schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
    }),
    'persist:profile-prof_ipc_test_user123',
    true
  );

  beforeEach(() => {
    handleMap.clear();
    windowContextRegistry.clear();
    manager = new ProfileIpcManager();
  });

  it('delivers ProfileContext derived strictly from event.sender to profile-scoped handler', async () => {
    const sender = makeMockSender(501);
    const ownerWindow = { id: 501, webContents: sender, isDestroyed: () => false } as any;
    windowContextRegistry.bindWindow(ownerWindow, profileContext);

    let receivedContext: any = null;
    manager.registerProfileScopedHandler('test-profile-channel', async (ctx, payload: any) => {
      receivedContext = ctx;
      return { success: true, greeting: `Hello, ${ctx.name}`, data: payload };
    });

    const handler = handleMap.get('test-profile-channel');
    expect(handler).toBeDefined();

    const response = await handler!({ sender, senderFrame: sender.mainFrame }, { message: 'hi' });
    expect(response.success).toBe(true);
    expect(receivedContext?.id).toBe(profileContext.id);
    expect(response.greeting).toBe('Hello, IPC User');
  });

  it('rejects unregistered or destroyed senders with sanitized UNAUTHORIZED_PROFILE_SENDER error', async () => {
    manager.registerProfileScopedHandler('secure-channel', async (ctx) => {
      return { success: true, profileId: ctx.id };
    });

    const handler = handleMap.get('secure-channel');
    const unknownSender = makeMockSender(999);

    const response = await handler!({ sender: unknownSender }, {});
    expect(response.success).toBe(false);
    expect(response.code).toBe('UNAUTHORIZED_PROFILE_SENDER');
    expect(response.error).toContain('Unauthorized profile sender');
  });

  it('does not return profile data after its owner sender is destroyed during an async handler', async () => {
    const sender = makeMockSender(503);
    const ownerWindow = { id: 503, webContents: sender, isDestroyed: () => false } as any;
    windowContextRegistry.bindWindow(ownerWindow, profileContext);
    let finish!: (value: unknown) => void;
    manager.registerProfileScopedHandler('async-owner-check', async (_context, _payload, _event, isCurrent) => {
      expect(isCurrent()).toBe(true);
      return await new Promise((resolve) => { finish = resolve; });
    });

    const handler = handleMap.get('async-owner-check')!;
    const pending = handler({ sender, senderFrame: sender.mainFrame }, {});
    await Promise.resolve();
    sender.destroy();
    finish({ success: true, secret: 'private profile data' });

    await expect(pending).resolves.toMatchObject({
      success: false,
      code: 'UNAUTHORIZED_PROFILE_SENDER',
    });
  });

  it('registers and executes global IPC handler', async () => {
    manager.registerGlobalHandler('global-channel', async (payload: any) => {
      return { success: true, result: payload.num * 2 };
    });

    const handler = handleMap.get('global-channel');
    expect(handler).toBeDefined();

    const sender = makeMockSender(502);
    const response = await handler!({ sender }, { num: 21 });
    expect(response.success).toBe(true);
    expect(response.result).toBe(42);
  });

  it('does not echo thrown profile or global handler details to renderer or console', async () => {
    const secret = 'PRIVATE_IPC_FAILURE_7167';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sender = makeMockSender(507);
    const ownerWindow = { id: 507, webContents: sender, isDestroyed: () => false } as any;
    windowContextRegistry.bindWindow(ownerWindow, profileContext);
    try {
      manager.registerProfileScopedHandler('private-profile-error', async () => { throw new Error(secret); });
      manager.registerGlobalHandler('private-global-error', async () => { throw new Error(secret); });

      const profileResult = await handleMap.get('private-profile-error')!({ sender, senderFrame: sender.mainFrame }, {});
      const globalResult = await handleMap.get('private-global-error')!({ sender }, {});

      expect(profileResult).toEqual({ success: false, error: 'Profile request failed.', code: 'PROFILE_HANDLER_ERROR' });
      expect(globalResult).toEqual({ success: false, error: 'Global request failed.', code: 'GLOBAL_HANDLER_ERROR' });
      expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
    } finally {
      log.mockRestore();
      windowContextRegistry.clear();
    }
  });

  it('classifies channels and lists them with their scopes', () => {
    manager.registerProfileScopedHandler('profile-action', async () => {});
    manager.registerGlobalHandler('global-action', async () => {});

    expect(manager.getClassification('profile-action')?.scope).toBe('profile');
    expect(manager.getClassification('global-action')?.scope).toBe('global');
    expect(manager.listClassifications()).toHaveLength(2);
  });
});

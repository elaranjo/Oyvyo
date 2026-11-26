import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { EventEmitter } from 'events';
import {
  ProfileRegistry,
  ProfileStorageFactory,
  windowContextRegistry,
  initializeBrowserProfilesDefaultSettings,
  storeManifestRegistry,
} from '../profiles';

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
  app: {
    isPackaged: false,
    getPath: (name: string) => `/mock/${name}`,
    isDefaultProtocolClient: () => false,
    setAsDefaultProtocolClient: () => true,
  },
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

function bindMockWindow(sender: any, context: any) {
  const window = { id: sender.id, webContents: sender, isDestroyed: () => false } as any;
  windowContextRegistry.bindWindow(window, context);
}

function eventFrom(sender: any) {
  return { sender, senderFrame: sender.mainFrame };
}

describe('Task 1.3, 4.1, 4.3: Settings IPC & Profile Administration UX Contracts', () => {
  let tempDir: string;
  let registry: ProfileRegistry;
  let storageFactory: ProfileStorageFactory;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ipc-settings-test-'));
    handleMap.clear();
    windowContextRegistry.clear();
    storeManifestRegistry.clear();

    registry = new ProfileRegistry({ storageDir: path.join(tempDir, 'reg') });
    await registry.initialize('Default');

    storageFactory = new ProfileStorageFactory({ baseDir: path.join(tempDir, 'storage') });

    initializeBrowserProfilesDefaultSettings(registry, storageFactory);
  });

  afterEach(() => {
    windowContextRegistry.clear();
    storeManifestRegistry.clear();
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('enforces sender-scoped authorization for browser-settings-get and update', async () => {
    const defaultCtx = registry.getDefaultProfileContext();
    const workCtx = registry.createProfile('Work');

    const defaultSender = makeMockSender(101);
    const workSender = makeMockSender(102);

    bindMockWindow(defaultSender, defaultCtx);
    bindMockWindow(workSender, workCtx);

    const getHandler = handleMap.get('browser-settings-get');
    const updateHandler = handleMap.get('browser-settings-update');
    expect(getHandler).toBeDefined();
    expect(updateHandler).toBeDefined();

    // 1. Unauthorized sender is blocked
    const unauthorizedSender = makeMockSender(999);
    const unauthRes = await getHandler!(eventFrom(unauthorizedSender), undefined);
    expect(unauthRes.success).toBe(false);
    expect(unauthRes.code).toBe('UNAUTHORIZED_PROFILE_SENDER');

    // 2. Default window updates its own settings
    await updateHandler!(
      eventFrom(defaultSender),
      {
        startup: { mode: 'home-pages', homePages: ['https://default-home.com'] },
        appearance: { defaultZoomLevel: 1.5, minFontSize: 8, standardFontSize: 18 },
      }
    );

    // 3. Work window updates its own settings
    await updateHandler!(
      eventFrom(workSender),
      {
        startup: { mode: 'home-pages', homePages: ['https://work-portal.internal'] },
        appearance: { defaultZoomLevel: 0.9, minFontSize: 6, standardFontSize: 14 },
      }
    );

    // 4. Default window reads only default settings
    const defaultSettingsRes = await getHandler!(eventFrom(defaultSender), undefined);
    expect(defaultSettingsRes.success).toBe(true);
    expect(defaultSettingsRes.settings.startup.homePages).toEqual(['https://default-home.com']);
    expect(defaultSettingsRes.settings.appearance.defaultZoomLevel).toBe(1.5);

    // 5. Work window reads only work settings
    const workSettingsRes = await getHandler!(eventFrom(workSender), undefined);
    expect(workSettingsRes.success).toBe(true);
    expect(workSettingsRes.settings.startup.homePages).toEqual(['https://work-portal.internal']);
    expect(workSettingsRes.settings.appearance.defaultZoomLevel).toBe(0.9);
  });

  it('provides profile administration contracts: list, create, rename', async () => {
    const defaultCtx = registry.getDefaultProfileContext();
    const sender = makeMockSender(101);
    bindMockWindow(sender, defaultCtx);

    const listHandler = handleMap.get('profile-list')!;
    const createHandler = handleMap.get('profile-create')!;
    const renameHandler = handleMap.get('profile-rename')!;

    // List profiles initially
    const list1 = await listHandler(eventFrom(sender), undefined);
    expect(list1.success).toBe(true);
    expect(list1.profiles.length).toBe(1);
    expect(list1.profiles[0].name).toBe('Default');

    // Create a new profile
    const createRes = await createHandler(eventFrom(sender), { name: 'School' });
    expect(createRes.success).toBe(true);
    expect(createRes.profile.name).toBe('School');

    // Rename created profile
    const renameRes = await renameHandler(
      eventFrom(sender),
      { id: createRes.profile.id, name: 'University' }
    );
    expect(renameRes.success).toBe(true);
    expect(renameRes.profile.name).toBe('University');

    // List profiles again
    const list2 = await listHandler(eventFrom(sender), undefined);
    expect(list2.profiles.length).toBe(2);
    expect(list2.profiles.find((p: any) => p.name === 'University')).toBeDefined();
  });

  it('rejects undeclared profile/settings IPC fields before changing registry or stores', async () => {
    const sender = makeMockSender(109);
    bindMockWindow(sender, registry.getDefaultProfileContext());
    const listHandler = handleMap.get('profile-list')!;
    const createHandler = handleMap.get('profile-create')!;
    const updateHandler = handleMap.get('browser-settings-update')!;
    const deleteHandler = handleMap.get('profile-delete-confirmed')!;

    expect(await createHandler(eventFrom(sender), { name: 'External', profileId: 'profile_other' }))
      .toMatchObject({ success: false, error: 'INVALID_ARGUMENT' });
    expect(await updateHandler(eventFrom(sender), { privacy: { blockThirdPartyCookies: true, skipConsent: true } }))
      .toMatchObject({ success: false, error: 'INVALID_ARGUMENT' });
    expect(await deleteHandler(eventFrom(sender), { profileId: 'profile_123', partition: 'persist:other' }))
      .toMatchObject({ success: false, error: 'INVALID_ARGUMENT' });
    expect((await listHandler(eventFrom(sender), undefined)).profiles).toHaveLength(1);
  });

  it('returns the target profile window created by the registered switch hook', async () => {
    const sourceContext = registry.getDefaultProfileContext();
    const targetContext = registry.createProfile('Personal');
    const sender = makeMockSender(103);
    bindMockWindow(sender, sourceContext);
    const service = initializeBrowserProfilesDefaultSettings(registry, storageFactory);
    service.registerSwitchHook(async (profileId) => {
      expect(profileId).toBe(targetContext.id);
      return { success: true, windowId: 503 };
    });

    const switchHandler = handleMap.get('profile-switch');
    expect(switchHandler).toBeDefined();
    await expect(switchHandler!(eventFrom(sender), { profileId: targetContext.id })).resolves.toEqual({
      success: true,
      windowId: 503,
    });
  });

  it('fails profile switching when no window service is registered', async () => {
    const defaultContext = registry.getDefaultProfileContext();
    const targetContext = registry.createProfile('Personal');
    const service = initializeBrowserProfilesDefaultSettings(registry, storageFactory);
    const result = await service.switchProfile(targetContext.id);
    expect(result).toEqual({ success: false, message: 'Profile window service is unavailable.' });
    expect(registry.getActiveProfileContext().id).toBe(defaultContext.id);
  });
  it('passes the writer barrier through the real profile-delete IPC registration',async()=>{
    const source=registry.getDefaultProfileContext(),target=registry.createProfile('Delete with journal'),sender=makeMockSender(801);
    bindMockWindow(sender,source);const directory=storageFactory.getProfileDirectory(target.id);fs.mkdirSync(directory,{recursive:true});
    const barrier=vi.fn(async(context)=>{expect(context.id).toBe(target.id);expect(context.status).toBe('pending-deletion');expect(fs.existsSync(directory)).toBe(true);});
    initializeBrowserProfilesDefaultSettings(registry,storageFactory,{beforeProfileStorageRemoval:barrier});
    const result=await handleMap.get('profile-delete-confirmed')!(eventFrom(sender),{profileId:target.id});
    expect(result.success).toBe(true);expect(barrier).toHaveBeenCalledOnce();expect(fs.existsSync(directory)).toBe(false);
  });

});

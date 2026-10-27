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
  let destroyed = false;
  emitter.isDestroyed = () => destroyed;
  emitter.destroy = () => {
    destroyed = true;
    emitter.emit('destroyed');
  };
  return emitter;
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

    windowContextRegistry.bindWebContents(defaultSender, defaultCtx);
    windowContextRegistry.bindWebContents(workSender, workCtx);

    const getHandler = handleMap.get('browser-settings-get');
    const updateHandler = handleMap.get('browser-settings-update');
    expect(getHandler).toBeDefined();
    expect(updateHandler).toBeDefined();

    // 1. Unauthorized sender is blocked
    const unauthorizedSender = makeMockSender(999);
    const unauthRes = await getHandler!({ sender: unauthorizedSender }, undefined);
    expect(unauthRes.success).toBe(false);
    expect(unauthRes.code).toBe('UNAUTHORIZED_PROFILE_SENDER');

    // 2. Default window updates its own settings
    await updateHandler!(
      { sender: defaultSender },
      {
        startup: { mode: 'home-pages', homePages: ['https://default-home.com'] },
        appearance: { defaultZoomLevel: 1.5, minFontSize: 8, standardFontSize: 18 },
      }
    );

    // 3. Work window updates its own settings
    await updateHandler!(
      { sender: workSender },
      {
        startup: { mode: 'home-pages', homePages: ['https://work-portal.internal'] },
        appearance: { defaultZoomLevel: 0.9, minFontSize: 6, standardFontSize: 14 },
      }
    );

    // 4. Default window reads only default settings
    const defaultSettingsRes = await getHandler!({ sender: defaultSender }, undefined);
    expect(defaultSettingsRes.success).toBe(true);
    expect(defaultSettingsRes.settings.startup.homePages).toEqual(['https://default-home.com']);
    expect(defaultSettingsRes.settings.appearance.defaultZoomLevel).toBe(1.5);

    // 5. Work window reads only work settings
    const workSettingsRes = await getHandler!({ sender: workSender }, undefined);
    expect(workSettingsRes.success).toBe(true);
    expect(workSettingsRes.settings.startup.homePages).toEqual(['https://work-portal.internal']);
    expect(workSettingsRes.settings.appearance.defaultZoomLevel).toBe(0.9);
  });

  it('provides profile administration contracts: list, create, rename', async () => {
    const defaultCtx = registry.getDefaultProfileContext();
    const sender = makeMockSender(101);
    windowContextRegistry.bindWebContents(sender, defaultCtx);

    const listHandler = handleMap.get('profile-list')!;
    const createHandler = handleMap.get('profile-create')!;
    const renameHandler = handleMap.get('profile-rename')!;

    // List profiles initially
    const list1 = await listHandler({ sender }, undefined);
    expect(list1.success).toBe(true);
    expect(list1.profiles.length).toBe(1);
    expect(list1.profiles[0].name).toBe('Default');

    // Create a new profile
    const createRes = await createHandler({ sender }, { name: 'School' });
    expect(createRes.success).toBe(true);
    expect(createRes.profile.name).toBe('School');

    // Rename created profile
    const renameRes = await renameHandler(
      { sender },
      { id: createRes.profile.id, name: 'University' }
    );
    expect(renameRes.success).toBe(true);
    expect(renameRes.profile.name).toBe('University');

    // List profiles again
    const list2 = await listHandler({ sender }, undefined);
    expect(list2.profiles.length).toBe(2);
    expect(list2.profiles.find((p: any) => p.name === 'University')).toBeDefined();
  });
});

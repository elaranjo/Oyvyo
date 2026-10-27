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
  StartupCoordinator,
  storeManifestRegistry,
} from '../profiles';
import { buildSearchQueryUrl } from '../profiles/search_catalog';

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

describe('Task 5: Independent Completion & Two-Profile E2E Verification', () => {
  let tempDir: string;
  let registry: ProfileRegistry;
  let storageFactory: ProfileStorageFactory;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'integration-settings-test-'));
    handleMap.clear();
    windowContextRegistry.clear();
    storeManifestRegistry.clear();

    registry = new ProfileRegistry({ storageDir: path.join(tempDir, 'reg') });
    await registry.initialize('Default');

    storageFactory = new ProfileStorageFactory({ baseDir: path.join(tempDir, 'storage') });
  });

  afterEach(() => {
    windowContextRegistry.clear();
    storeManifestRegistry.clear();
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  describe('Task 5.1: Independent completion without downstream adapters', () => {
    it('executes canonical search, download prefs, appearance and startup without omnibox or download manager', async () => {
      const service = initializeBrowserProfilesDefaultSettings(registry, storageFactory);
      const defaultCtx = registry.getDefaultProfileContext();

      const currentSettings = await service.getSettings(defaultCtx);
      // Configure custom search engine and startup mode
      const updated = await service.updateSettings(defaultCtx, {
        startup: { mode: 'restore', homePages: [] },
        search: {
          defaultProviderId: 'duckduckgo',
          providers: [...currentSettings.search.providers],
        },
        downloads: {
          downloadDirectory: '/custom/downloads',
          askEveryTime: false,
        },
        appearance: {
          defaultZoomLevel: 1.1,
          minFontSize: 8,
          standardFontSize: 16,
        },
      });

      expect(updated.startup.mode).toBe('restore');
      expect(updated.downloads.askEveryTime).toBe(false);

      // Verify pure search query generator functions without omnibox
      const ddg = updated.search.providers.find((p) => p.id === 'duckduckgo')!;
      const queryUrl = buildSearchQueryUrl(ddg, 'independent testing query');
      expect(queryUrl).toBe('https://duckduckgo.com/?q=independent%20testing%20query');

      // Verify startup coordinator falls back gracefully with absent session provider
      const startup = new StartupCoordinator();
      const openedTabs: string[] = [];
      startup.registerNewTabProvider({
        openNewTab: async () => {
          openedTabs.push('fallback-new-tab');
        },
      });

      const dispatchResult = await startup.dispatchStartup(defaultCtx, updated);
      expect(dispatchResult.resolvedAction).toBe('restore-fallback-new-tab');
      expect(openedTabs.length).toBe(1);
    });
  });

  describe('Task 5.2: Two-Profile E2E Lifecycle & Isolation', () => {
    it('handles create, rename, window binding, settings isolation, guarded delete, and retry', async () => {
      const service = initializeBrowserProfilesDefaultSettings(registry, storageFactory);
      const defaultCtx = registry.getDefaultProfileContext();

      // 1. Create a second profile
      const developerProfile = service.createProfile('Developer');
      expect(developerProfile.id).not.toBe(defaultCtx.id);
      expect(developerProfile.name).toBe('Developer');

      // 2. Rename second profile
      const renamed = service.renameProfile(developerProfile.id, 'Senior Developer');
      expect(renamed.name).toBe('Senior Developer');

      // 3. Simulate two browser windows/senders
      const defaultSender = makeMockSender(201);
      const devSender = makeMockSender(202);

      bindMockWindow(defaultSender, defaultCtx);
      bindMockWindow(devSender, renamed);

      // 4. Update settings on both windows via IPC
      const updateHandler = handleMap.get('browser-settings-update')!;
      const getHandler = handleMap.get('browser-settings-get')!;

      await updateHandler(
        eventFrom(defaultSender),
        {
          startup: { mode: 'home-pages', homePages: ['https://google.com'] },
          appearance: { defaultZoomLevel: 1.0, minFontSize: 6, standardFontSize: 16 },
        }
      );

      await updateHandler(
        eventFrom(devSender),
        {
          startup: { mode: 'home-pages', homePages: ['https://github.com', 'https://stackoverflow.com'] },
          appearance: { defaultZoomLevel: 1.25, minFontSize: 10, standardFontSize: 20 },
        }
      );

      // Verify complete isolation
      const defRes = await getHandler(eventFrom(defaultSender), undefined);
      const devRes = await getHandler(eventFrom(devSender), undefined);

      expect(defRes.settings.startup.homePages).toEqual(['https://google.com']);
      expect(defRes.settings.appearance.defaultZoomLevel).toBe(1.0);

      expect(devRes.settings.startup.homePages).toEqual(['https://github.com', 'https://stackoverflow.com']);
      expect(devRes.settings.appearance.defaultZoomLevel).toBe(1.25);

      // 5. Guarded delete: attempting to delete dev profile while devSender is open fails
      const deleteHandler = handleMap.get('profile-delete-confirmed')!;
      const guardedAttempt = await deleteHandler(
        eventFrom(defaultSender),
        { profileId: renamed.id }
      );
      expect(guardedAttempt.success).toBe(false);
      expect(guardedAttempt.code).toBe('WINDOWS_OPEN');

      // Profile is still active
      expect(registry.getProfile(renamed.id)?.status).toBe('active');

      // 6. Close dev window and retry deletion
      windowContextRegistry.unbindWebContents(devSender);

      const successfulDelete = await deleteHandler(
        eventFrom(defaultSender),
        { profileId: renamed.id }
      );
      expect(successfulDelete.success).toBe(true);
      expect(registry.getProfile(renamed.id)?.status).toBe('deleted');

      // Only Default profile remains listed
      const remainingProfiles = service.listProfiles();
      expect(remainingProfiles.length).toBe(1);
      expect(remainingProfiles[0].id).toBe(defaultCtx.id);
    });
  });
});

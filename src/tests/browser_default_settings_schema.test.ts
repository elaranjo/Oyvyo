import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION,
  DEFAULT_BROWSER_SETTINGS,
  validateBrowserDefaultSettings,
  validateStartupSettings,
  validateDownloadSettings,
  validateAppearanceSettings,
  isSafeStartupUrl,
} from '../profiles/settings_schemas';
import {
  ProfileRegistry,
  ProfileStorageFactory,
  storeManifestRegistry,
  initializeBrowserProfilesDefaultSettings,
  assertSecurityPrerequisites,
  verifySecurityPrerequisites,
} from '../profiles';
import { ProfileSettingsService } from '../profiles/settings_ipc';
import { CookiePolicyService } from '../privacy/cookie_policy';
import { getTabPreferences } from '../main/tabs';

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

describe('BrowserDefaultSettings Schemas & Foundation Integration', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-settings-test-'));
    handleMap.clear();
    storeManifestRegistry.clear();
  });

  afterEach(() => {
    storeManifestRegistry.clear();
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  describe('Task 1.1: Security Prerequisites & Version Check', () => {
    it('verifies security prerequisites pass under standard environment', () => {
      expect(() => assertSecurityPrerequisites({ isPackaged: false })).not.toThrow();
    });

    it('verifies security prerequisites invariants check', () => {
      const res = verifySecurityPrerequisites({ isPackaged: true });
      expect(res.passed).toBe(true);
      expect(res.violations).toHaveLength(0);
    });
  });

  describe('Task 1.2: Store Manifest Registration & Profile-Scoped Storage', () => {
    it('registers browser-settings store and persists settings profile-isolated', async () => {
      const reg = new ProfileRegistry({ storageDir: path.join(tempDir, 'reg') });
      await reg.initialize('Default');
      const ctx = reg.getDefaultProfileContext();

      const factory = new ProfileStorageFactory({ baseDir: path.join(tempDir, 'storage') });
      const service = initializeBrowserProfilesDefaultSettings(reg, factory);

      // Verify manifest registered
      expect(storeManifestRegistry.hasStore('browser-settings')).toBe(true);

      // Read default settings
      const settings = await service.getSettings(ctx);
      expect(settings.schemaVersion).toBe(CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION);
      expect(settings.startup.mode).toBe('restore');
      expect(settings.search.defaultProviderId).toBe('google');

      // Update settings for default profile
      const updated = await service.updateSettings(ctx, {
        startup: { mode: 'home-pages', homePages: ['https://example.com', 'https://github.com'] },
        appearance: { defaultZoomLevel: 1.25, minFontSize: 8, standardFontSize: 18 },
      });
      expect(updated.startup.mode).toBe('home-pages');
      expect(updated.startup.homePages).toEqual(['https://example.com', 'https://github.com']);
      expect(updated.appearance.defaultZoomLevel).toBe(1.25);

      await service.updateSettings(ctx, {
        downloads: { downloadDirectory: path.join(tempDir, 'downloads'), askEveryTime: false },
      });
      expect(service.getDownloadSettingsSync(ctx.id)).toEqual({
        downloadDirectory: path.join(tempDir, 'downloads'),
        askEveryTime: false,
      });

      // Verify file written in profile-scoped directory
      const storePath = factory.getStoreFilePath(ctx.id, 'browser-settings');
      expect(fs.existsSync(storePath)).toBe(true);
      const envelope = JSON.parse(fs.readFileSync(storePath, 'utf-8'));
      expect(envelope.profileId).toBe(ctx.id);
      expect(envelope.kind).toBe('browser-settings');
      expect(envelope.data.startup.mode).toBe('home-pages');

      factory.closeAllHandlesForProfile(ctx.id);
      const restartedFactory = new ProfileStorageFactory({ baseDir: path.join(tempDir, 'storage') });
      const restartedService = new ProfileSettingsService(reg, restartedFactory);
      await restartedService.getSettings(ctx);
      expect(restartedService.getDownloadSettingsSync(ctx.id)).toEqual({
        downloadDirectory: path.join(tempDir, 'downloads'),
        askEveryTime: false,
      });
      restartedFactory.closeAllHandlesForProfile(ctx.id);
    });

    it('persists cookie policy independently per profile and reapplies it after settings reload', async () => {
      const reg = new ProfileRegistry({ storageDir: path.join(tempDir, 'reg-cookie') });
      await reg.initialize('Default');
      const defaultContext = reg.getDefaultProfileContext();
      const workContext = reg.createProfile('Work');
      const factory = new ProfileStorageFactory({ baseDir: path.join(tempDir, 'storage-cookie') });
      const runtimePolicy = new CookiePolicyService();
      const applyPolicy = (context: any, privacy: { blockThirdPartyCookies: boolean }) => {
        runtimePolicy.setBlockThirdParty(privacy.blockThirdPartyCookies, context.partition);
      };
      const settings = initializeBrowserProfilesDefaultSettings(reg, factory, {
        onPrivacySettingsChanged: applyPolicy,
      });

      await settings.updateSettings(defaultContext, { privacy: { blockThirdPartyCookies: true } });
      await settings.updateSettings(workContext, { privacy: { blockThirdPartyCookies: false } });
      await settings.updateSettings(defaultContext, { tabs: { lastTabPolicy: 'close-window', openLinksInBackground: false, cycleByRecentlyUsed: false, overflowBehavior: 'scroll', maxRecentlyClosed: 25 } });
      await settings.updateSettings(workContext, { tabs: { lastTabPolicy: 'new-tab', openLinksInBackground: true, cycleByRecentlyUsed: true, overflowBehavior: 'search', maxRecentlyClosed: 75 } });
      await settings.updateSettings(defaultContext, { appearance: { defaultZoomLevel: 1, minFontSize: 6, standardFontSize: 16, theme: 'dark' } });
      await settings.updateSettings(workContext, { appearance: { defaultZoomLevel: 1, minFontSize: 6, standardFontSize: 16, theme: 'light' } });
      expect(runtimePolicy.isBlockThirdPartyEnabled(defaultContext.partition)).toBe(true);
      expect(runtimePolicy.isBlockThirdPartyEnabled(workContext.partition)).toBe(false);
      expect(getTabPreferences(defaultContext.id)).toMatchObject({ lastTabPolicy: 'close-window', openLinksInBackground: false, cycleByRecentlyUsed: false, maxRecentlyClosed: 25 });
      expect(getTabPreferences(workContext.id)).toMatchObject({ lastTabPolicy: 'new-tab', openLinksInBackground: true, cycleByRecentlyUsed: true, maxRecentlyClosed: 75 });

      factory.closeAllHandlesForProfile(defaultContext.id);
      factory.closeAllHandlesForProfile(workContext.id);
      const restartedFactory = new ProfileStorageFactory({ baseDir: path.join(tempDir, 'storage-cookie') });
      const restartedSettings = new ProfileSettingsService(reg, restartedFactory, applyPolicy);
      const restartedDefault = await restartedSettings.getSettings(defaultContext);
      const restartedWork = await restartedSettings.getSettings(workContext);

      expect(restartedDefault.appearance.theme).toBe('dark');
      expect(restartedWork.appearance.theme).toBe('light');

      expect(runtimePolicy.isBlockThirdPartyEnabled(defaultContext.partition)).toBe(true);
      expect(runtimePolicy.isBlockThirdPartyEnabled(workContext.partition)).toBe(false);
      restartedFactory.closeAllHandlesForProfile(defaultContext.id);
      restartedFactory.closeAllHandlesForProfile(workContext.id);
    });
  });

  describe('Task 2.1: Startup Policy Validation', () => {
    it('validates safe and unsafe startup URLs', () => {
      expect(isSafeStartupUrl('https://www.google.com')).toBe(true);
      expect(isSafeStartupUrl('http://localhost:3000')).toBe(true);
      expect(isSafeStartupUrl('about:blank')).toBe(true);

      // Unsafe schemes rejected
      expect(isSafeStartupUrl('javascript:alert(1)')).toBe(false);
      expect(isSafeStartupUrl('data:text/html,<h1>bad</h1>')).toBe(false);
      expect(isSafeStartupUrl('file:///etc/passwd')).toBe(false);
      expect(isSafeStartupUrl('not-a-url')).toBe(false);
      expect(isSafeStartupUrl('')).toBe(false);
    });

    it('accepts valid new-tab, home-pages, and restore startup settings', () => {
      expect(validateStartupSettings({ mode: 'new-tab', homePages: [] })).toEqual({
        mode: 'new-tab',
        homePages: [],
      });

      expect(
        validateStartupSettings({
          mode: 'home-pages',
          homePages: ['https://google.com', 'https://duckduckgo.com'],
        })
      ).toEqual({
        mode: 'home-pages',
        homePages: ['https://google.com', 'https://duckduckgo.com'],
      });

      expect(validateStartupSettings({ mode: 'restore', homePages: [] })).toEqual({
        mode: 'restore',
        homePages: [],
      });
    });

    it('rejects invalid startup settings', () => {
      // Invalid mode
      expect(() => validateStartupSettings({ mode: 'invalid-mode', homePages: [] })).toThrow(/Invalid startup mode/);

      // Empty homePages when mode is home-pages
      expect(() => validateStartupSettings({ mode: 'home-pages', homePages: [] })).toThrow(
        /homePages list is empty/
      );

      // Unsafe home page URL
      expect(() =>
        validateStartupSettings({ mode: 'home-pages', homePages: ['javascript:evil()'] })
      ).toThrow(/Invalid or unsafe home page URL/);
    });
  });

  describe('Task 2.3: Download Preferences Validation', () => {
    it('accepts valid download directory and askEveryTime toggle', () => {
      const valid = validateDownloadSettings({
        downloadDirectory: '/Users/test/Downloads',
        askEveryTime: true,
      });
      expect(valid.downloadDirectory).toBe('/Users/test/Downloads');
      expect(valid.askEveryTime).toBe(true);

      const noDir = validateDownloadSettings({
        downloadDirectory: undefined,
        askEveryTime: false,
      });
      expect(noDir.downloadDirectory).toBeUndefined();
      expect(noDir.askEveryTime).toBe(false);
    });

    it('rejects download directory with null bytes or non-boolean toggle', () => {
      expect(() =>
        validateDownloadSettings({
          downloadDirectory: '/path/with\0null',
          askEveryTime: true,
        })
      ).toThrow(/null characters/);

      expect(() =>
        validateDownloadSettings({
          askEveryTime: 'yes' as any,
        })
      ).toThrow(/must be a boolean/);
    });
  });

  describe('Task 2.4: Appearance Preferences Validation', () => {
    it('validates zoom bounds [0.25, 5.0] and font sizes', () => {
      const valid = validateAppearanceSettings({
        defaultZoomLevel: 1.5,
        minFontSize: 10,
        standardFontSize: 16,
      });
      expect(valid.defaultZoomLevel).toBe(1.5);
      expect(valid.minFontSize).toBe(10);
      expect(valid.standardFontSize).toBe(16);
    });

    it('rejects out-of-bounds zoom or invalid font ranges', () => {
      // Zoom out of bounds
      expect(() =>
        validateAppearanceSettings({ defaultZoomLevel: 0.1, minFontSize: 6, standardFontSize: 16 })
      ).toThrow(/outside allowed bounds/);
      expect(() =>
        validateAppearanceSettings({ defaultZoomLevel: 6.0, minFontSize: 6, standardFontSize: 16 })
      ).toThrow(/outside allowed bounds/);

      // Min font > Standard font
      expect(() =>
        validateAppearanceSettings({ defaultZoomLevel: 1.0, minFontSize: 20, standardFontSize: 12 })
      ).toThrow(/minFontSize .* cannot exceed standardFontSize/);

      // Out of bounds min font
      expect(() =>
        validateAppearanceSettings({ defaultZoomLevel: 1.0, minFontSize: 4, standardFontSize: 16 })
      ).toThrow(/minFontSize must be an integer between 6 and 24/);
    });
  });

  describe('Full BrowserDefaultSettings Validator', () => {
    it('validates and round-trips complete settings', () => {
      const validated = validateBrowserDefaultSettings(DEFAULT_BROWSER_SETTINGS);
      expect(validated.schemaVersion).toBe(CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION);
      expect(validated.startup.mode).toBe('restore');
      expect(validated.search.providers.length).toBeGreaterThan(0);
      expect(validated.downloads.askEveryTime).toBe(true);
      expect(validated.appearance.defaultZoomLevel).toBe(1.0);
    });
  });
});

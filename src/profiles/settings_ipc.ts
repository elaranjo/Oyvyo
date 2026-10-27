import type { ProfileContext, ProfileMetadata } from './schemas';
import { CURRENT_PROFILE_SCHEMA_VERSION, CURRENT_REGISTRY_SCHEMA_VERSION } from './schemas';
import { assertSecurityPrerequisites } from './security_prerequisites';
import { storeManifestRegistry } from './store_manifest_registry';
import { ProfileStorageFactory, profileIpcManager, ProfileRegistry, windowContextRegistry } from './index';
import {
  BROWSER_SETTINGS_STORE_KIND,
  CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION,
  DEFAULT_BROWSER_SETTINGS,
  migrateBrowserDefaultSettings,
  type BrowserDefaultSettings,
  validateBrowserDefaultSettings,
} from './settings_schemas';
import { ProfileDeletionCoordinator, type ProfileDeletionResult } from './profile_deletion_coordinator';
import { defaultBrowserAdapter, type DefaultBrowserCheckResult, type DefaultBrowserRequestResult } from './default_browser_adapter';
import { setTabPreferences } from '../main/tabs';

export type ProfileSwitchHook = (targetProfileId: string) => Promise<{ success: boolean; windowId?: number }>;

export class ProfileSettingsService {
  private deletionCoordinator: ProfileDeletionCoordinator;
  private switchHook: ProfileSwitchHook | null = null;

  constructor(
    private registry: ProfileRegistry,
    private storageFactory: ProfileStorageFactory
  ) {
    this.deletionCoordinator = new ProfileDeletionCoordinator(
      this.registry,
      this.storageFactory,
      windowContextRegistry
    );
  }

  public registerSwitchHook(hook: ProfileSwitchHook | null): void {
    this.switchHook = hook;
  }

  public async getSettings(context: ProfileContext): Promise<BrowserDefaultSettings> {
    const handle = await this.storageFactory.openStore<BrowserDefaultSettings>(
      context,
      BROWSER_SETTINGS_STORE_KIND,
      CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION
    );

    const stored = await handle.read();
    if (!stored) {
      // Initialize with default settings
      await handle.write(DEFAULT_BROWSER_SETTINGS);
      return { ...DEFAULT_BROWSER_SETTINGS };
    }

    const migrated = migrateBrowserDefaultSettings(stored);
    setTabPreferences(migrated.tabs);
    return migrated;
  }

  public async updateSettings(
    context: ProfileContext,
    updates: Partial<BrowserDefaultSettings>
  ): Promise<BrowserDefaultSettings> {
    const current = await this.getSettings(context);

    const merged: BrowserDefaultSettings = {
      schemaVersion: CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION,
      startup: updates.startup ? { ...current.startup, ...updates.startup } : current.startup,
      search: updates.search ? { ...current.search, ...updates.search } : current.search,
      downloads: updates.downloads ? { ...current.downloads, ...updates.downloads } : current.downloads,
      appearance: updates.appearance ? { ...current.appearance, ...updates.appearance } : current.appearance,
      system: updates.system ? { ...current.system, ...updates.system } : current.system,
      tabs: updates.tabs ? { ...current.tabs, ...updates.tabs } : current.tabs,
    };

    const validated = validateBrowserDefaultSettings(merged);
    setTabPreferences(validated.tabs);

    const handle = await this.storageFactory.openStore<BrowserDefaultSettings>(
      context,
      BROWSER_SETTINGS_STORE_KIND,
      CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION
    );

    await handle.write(validated);
    return validated;
  }

  public listProfiles(): ProfileMetadata[] {
    return this.registry.listProfiles();
  }

  public createProfile(name: string, options: Partial<ProfileMetadata> = {}): ProfileContext {
    return this.registry.createProfile(name, options);
  }

  public renameProfile(id: string, name: string): ProfileContext {
    return this.registry.updateProfile(id, { name });
  }

  public async deleteProfile(profileId: string): Promise<ProfileDeletionResult> {
    return this.deletionCoordinator.deleteProfile(profileId);
  }

  public async switchProfile(targetProfileId: string): Promise<{ success: boolean; message?: string }> {
    const target = this.registry.getProfile(targetProfileId);
    if (!target || target.status === 'deleted') {
      return { success: false, message: `Profile '${targetProfileId}' not found.` };
    }

    if (this.switchHook) {
      const res = await this.switchHook(targetProfileId);
      return res;
    }

    // Default fallback: activate in registry
    this.registry.setActiveProfile(targetProfileId);
    return { success: true };
  }
}

/**
 * Initializes and registers browser default settings and profile administration IPC handlers.
 * Verifies all security prerequisites and foundation contracts before proceeding.
 */
export function initializeBrowserProfilesDefaultSettings(
  registry: ProfileRegistry,
  storageFactory: ProfileStorageFactory,
  options: { allowInsecureDev?: boolean } = {}
): ProfileSettingsService {
  // 1. Verify executable security prerequisites & foundation versions
  assertSecurityPrerequisites(options);

  if (CURRENT_PROFILE_SCHEMA_VERSION < 1 || CURRENT_REGISTRY_SCHEMA_VERSION < 1) {
    throw new Error('[BrowserSettings] Incompatible Profile Foundation version.');
  }

  // 2. Register Store Manifest for browser settings
  if (!storeManifestRegistry.hasStore(BROWSER_SETTINGS_STORE_KIND)) {
    storeManifestRegistry.registerStore({
      kind: BROWSER_SETTINGS_STORE_KIND,
      version: CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION,
      minSupportedVersion: 1,
      description: 'Canonical default browser settings store',
      validate: (data: unknown) => {
        try {
          validateBrowserDefaultSettings(data);
          return true;
        } catch {
          return false;
        }
      },
      migrate: async (fromVersion: number, data: unknown) => {
        return fromVersion < CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION ? migrateBrowserDefaultSettings(data) : data;
      },
    });
  }

  const service = new ProfileSettingsService(registry, storageFactory);

  // 3. Register Profile-Scoped IPC Channels
  profileIpcManager.registerProfileScopedHandler<void, { success: boolean; settings: BrowserDefaultSettings }>(
    'browser-settings-get',
    async (context) => {
      const settings = await service.getSettings(context);
      return { success: true, settings };
    },
    'Fetches settings for the sender profile context'
  );

  profileIpcManager.registerProfileScopedHandler<
    Partial<BrowserDefaultSettings>,
    { success: boolean; settings?: BrowserDefaultSettings; error?: string }
  >(
    'browser-settings-update',
    async (context, payload) => {
      const updated = await service.updateSettings(context, payload);
      return { success: true, settings: updated };
    },
    'Updates settings for the sender profile context'
  );

  profileIpcManager.registerProfileScopedHandler<void, { success: boolean; profile: ProfileContext }>(
    'profile-current',
    (context) => {
      return { success: true, profile: context };
    },
    'Returns current verified ProfileContext for sender'
  );

  profileIpcManager.registerProfileScopedHandler<void, { success: boolean; profiles: ProfileMetadata[] }>(
    'profile-list',
    () => {
      return { success: true, profiles: service.listProfiles() };
    },
    'Lists non-deleted profiles'
  );

  profileIpcManager.registerProfileScopedHandler<
    { name: string; color?: string; avatar?: string },
    { success: boolean; profile?: ProfileContext; error?: string }
  >(
    'profile-create',
    (_context, payload) => {
      const newCtx = service.createProfile(payload.name, payload);
      return { success: true, profile: newCtx };
    },
    'Creates a new profile'
  );

  profileIpcManager.registerProfileScopedHandler<
    { id: string; name: string },
    { success: boolean; profile?: ProfileContext; error?: string }
  >(
    'profile-rename',
    (_context, payload) => {
      const updated = service.renameProfile(payload.id, payload.name);
      return { success: true, profile: updated };
    },
    'Renames an existing profile'
  );

  profileIpcManager.registerProfileScopedHandler<
    { profileId: string },
    ProfileDeletionResult
  >(
    'profile-delete-confirmed',
    async (_context, payload) => {
      return await service.deleteProfile(payload.profileId);
    },
    'Confirmed profile deletion with open-window guard and handle teardown'
  );

  profileIpcManager.registerProfileScopedHandler<
    { profileId: string },
    { success: boolean; message?: string }
  >(
    'profile-switch',
    async (_context, payload) => {
      return await service.switchProfile(payload.profileId);
    },
    'Switches active window context to target profile'
  );

  profileIpcManager.registerProfileScopedHandler<void, DefaultBrowserCheckResult>(
    'default-browser-check',
    async () => {
      return await defaultBrowserAdapter.checkStatus();
    },
    'Checks system default browser status'
  );

  profileIpcManager.registerProfileScopedHandler<void, DefaultBrowserRequestResult>(
    'default-browser-request',
    async () => {
      return await defaultBrowserAdapter.requestSetDefault();
    },
    'Requests system default browser association'
  );

  return service;
}

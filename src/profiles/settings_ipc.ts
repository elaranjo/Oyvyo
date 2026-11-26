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
  type PrivacySettings,
  validateBrowserDefaultSettings,
} from './settings_schemas';
import { ProfileDeletionCoordinator, type ProfileDeletionResult, type BeforeProfileStorageRemoval } from './profile_deletion_coordinator';
import { defaultBrowserAdapter, type DefaultBrowserCheckResult, type DefaultBrowserRequestResult } from './default_browser_adapter';
import { setTabPreferences } from '../main/tabs';
import {
  validateBrowserSettingsPatch,
  validateProfileCreateRequest,
  validateProfileRenameRequest,
  validateProfileTargetRequest,
} from '../security/ipc_payload_schemas';

export type ProfileSwitchHook = (targetProfileId: string) => Promise<{ success: boolean; windowId?: number; message?: string }>;
export type PrivacySettingsChangedHook = (context: ProfileContext, settings: PrivacySettings) => void;

export class ProfileSettingsService {
  private deletionCoordinator: ProfileDeletionCoordinator;
  private switchHook: ProfileSwitchHook | null = null;
  private downloadSettingsByProfile = new Map<string, BrowserDefaultSettings['downloads']>();

  constructor(
    private registry: ProfileRegistry,
    private storageFactory: ProfileStorageFactory,
    private onPrivacySettingsChanged?: PrivacySettingsChangedHook,
    beforeStorageRemoval?: BeforeProfileStorageRemoval
  ) {
    this.deletionCoordinator = new ProfileDeletionCoordinator(
      this.registry,
      this.storageFactory,
      windowContextRegistry,
      beforeStorageRemoval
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
      this.onPrivacySettingsChanged?.(context, DEFAULT_BROWSER_SETTINGS.privacy);
      this.downloadSettingsByProfile.set(context.id, { ...DEFAULT_BROWSER_SETTINGS.downloads });
      return { ...DEFAULT_BROWSER_SETTINGS };
    }

    const migrated = migrateBrowserDefaultSettings(stored);
    this.downloadSettingsByProfile.set(context.id, { ...migrated.downloads });
    setTabPreferences(migrated.tabs, context.id);
    this.onPrivacySettingsChanged?.(context, migrated.privacy);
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
      privacy: updates.privacy ? { ...current.privacy, ...updates.privacy } : current.privacy,
    };

    const validated = validateBrowserDefaultSettings(merged);
    setTabPreferences(validated.tabs, context.id);

    const handle = await this.storageFactory.openStore<BrowserDefaultSettings>(
      context,
      BROWSER_SETTINGS_STORE_KIND,
      CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION
    );

    await handle.write(validated);
    this.downloadSettingsByProfile.set(context.id, { ...validated.downloads });
    this.onPrivacySettingsChanged?.(context, validated.privacy);
    return validated;
  }

  /**
   * Returns the last hydrated download preferences without crossing an async
   * boundary. Electron requires save-path/dialog options to be set inside the
   * synchronous `will-download` event callback.
   */
  public getDownloadSettingsSync(profileId: string): BrowserDefaultSettings['downloads'] {
    return { ...(this.downloadSettingsByProfile.get(profileId) ?? DEFAULT_BROWSER_SETTINGS.downloads) };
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

  public async switchProfile(targetProfileId: string): Promise<{ success: boolean; windowId?: number; message?: string }> {
    const target = this.registry.getProfile(targetProfileId);
    if (!target || target.status === 'deleted') {
      return { success: false, message: `Profile '${targetProfileId}' not found.` };
    }

    if (this.switchHook) {
      const res = await this.switchHook(targetProfileId);
      return res;
    }

    return { success: false, message: 'Profile window service is unavailable.' };
  }
}

/**
 * Initializes and registers browser default settings and profile administration IPC handlers.
 * Verifies all security prerequisites and foundation contracts before proceeding.
 */
export function initializeBrowserProfilesDefaultSettings(
  registry: ProfileRegistry,
  storageFactory: ProfileStorageFactory,
  options: { allowInsecureDev?: boolean; onPrivacySettingsChanged?: PrivacySettingsChangedHook; beforeProfileStorageRemoval?: BeforeProfileStorageRemoval } = {}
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

  const service = new ProfileSettingsService(registry, storageFactory, options.onPrivacySettingsChanged, options.beforeProfileStorageRemoval);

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
      if (!validateBrowserSettingsPatch(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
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
      if (!validateProfileCreateRequest(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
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
      if (!validateProfileRenameRequest(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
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
      if (!validateProfileTargetRequest(payload)) return { success: false, profileId: '', code: 'INVALID_PROFILE_ID', error: 'INVALID_ARGUMENT' };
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
      if (!validateProfileTargetRequest(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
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

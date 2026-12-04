import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { app } from 'electron';
import {
  CURRENT_REGISTRY_SCHEMA_VERSION,
  CURRENT_PROFILE_SCHEMA_VERSION,
  type ProfileMetadata,
  type ProfileRegistryData,
  type ProfileContext,
  type ProfileStatus,
  isValidProfileId,
  isValidStatusTransition,
  validateProfileMetadata,
  validateProfileRegistry,
  createProfileContext,
} from './schemas';
import { resolveProfilePartition } from './partition_resolver';
import { safeErrorNameForLog } from '../security/log_redaction';

export interface ProfileRegistryOptions {
  storageDir?: string;
  autoSave?: boolean;
}

/**
 * Manages the persistent registry of user profiles with atomic file I/O,
 * last-known-good backup recovery, and opaque ID generation.
 */
export class ProfileRegistry {
  private storageDir: string;
  private registryFilePath: string;
  private backupFilePath: string;
  private data: ProfileRegistryData | null = null;
  private autoSave: boolean;

  constructor(options: ProfileRegistryOptions = {}) {
    this.storageDir = options.storageDir ?? this.getDefaultStorageDir();
    this.registryFilePath = path.join(this.storageDir, 'profiles.json');
    this.backupFilePath = path.join(this.storageDir, 'profiles.json.bak');
    this.autoSave = options.autoSave ?? true;
  }

  private getDefaultStorageDir(): string {
    if (typeof app !== 'undefined' && app?.getPath) {
      try {
        return path.join(app.getPath('userData'), 'profiles');
      } catch {
        // Fall back to default
      }
    }
    return path.resolve(process.cwd(), 'user_data', 'profiles');
  }

  /**
   * Generates an opaque, non-guessable, collision-free profile ID.
   */
  public generateProfileId(): string {
    return 'prof_' + crypto.randomBytes(16).toString('hex');
  }

  /**
   * Initializes the registry by loading from disk or creating initial registry.
   */
  public async initialize(defaultName: string = 'Default'): Promise<ProfileRegistryData> {
    if (!fs.existsSync(this.storageDir)) {
      fs.mkdirSync(this.storageDir, { recursive: true });
    }

    if (fs.existsSync(this.registryFilePath)) {
      try {
        this.data = this.readRegistryFile(this.registryFilePath);
        return this.data;
      } catch (primaryError) {
        console.warn('[ProfileRegistry] Primary registry corrupted or invalid. Attempting backup recovery...', safeErrorNameForLog(primaryError));
        if (fs.existsSync(this.backupFilePath)) {
          try {
            this.data = this.readRegistryFile(this.backupFilePath);
            // Restore primary from backup
            this.writeRegistryAtomic(this.data);
            console.info('[ProfileRegistry] Restored registry successfully from backup.');
            return this.data;
          } catch (backupError) {
            console.error('[ProfileRegistry] Backup registry also corrupted:', safeErrorNameForLog(backupError));
            throw new Error('[ProfileRegistry] Fatal: Failed to recover profiles registry.');
          }
        }
        throw primaryError;
      }
    }

    // Create fresh initial registry with Default profile
    const defaultId = this.generateProfileId();
    const now = new Date().toISOString();
    const defaultProfile: ProfileMetadata = {
      id: defaultId,
      name: defaultName,
      createdAt: now,
      updatedAt: now,
      status: 'active',
      schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
    };

    const initialData: ProfileRegistryData = {
      version: CURRENT_REGISTRY_SCHEMA_VERSION,
      defaultProfileId: defaultId,
      activeProfileId: defaultId,
      profiles: {
        [defaultId]: defaultProfile,
      },
      lastUpdated: now,
    };

    this.data = initialData;
    this.writeRegistryAtomic(initialData);
    return initialData;
  }

  private readRegistryFile(filePath: string): ProfileRegistryData {
    const content = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(content);
    return validateProfileRegistry(parsed);
  }

  /**
   * Atomically writes registry data to disk with last-known-good backup.
   */
  private writeRegistryAtomic(data: ProfileRegistryData): void {
    const validated = validateProfileRegistry(data);
    if (!fs.existsSync(this.storageDir)) {
      fs.mkdirSync(this.storageDir, { recursive: true });
    }

    // Save existing valid registry as backup before overwriting
    if (fs.existsSync(this.registryFilePath)) {
      try {
        fs.copyFileSync(this.registryFilePath, this.backupFilePath);
      } catch (err) {
        console.warn('[ProfileRegistry] Failed to update backup file:', safeErrorNameForLog(err));
      }
    }

    const tempPath = `${this.registryFilePath}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const serialized = JSON.stringify(validated, null, 2);

    try {
      fs.writeFileSync(tempPath, serialized, 'utf-8');
      fs.renameSync(tempPath, this.registryFilePath);
    } catch (err) {
      if (fs.existsSync(tempPath)) {
        try {
          fs.unlinkSync(tempPath);
        } catch {
          // Cleanup error ignored
        }
      }
      throw err;
    }
  }

  public getRegistryData(): ProfileRegistryData {
    if (!this.data) {
      throw new Error('[ProfileRegistry] Registry has not been initialized. Call initialize() first.');
    }
    return this.data;
  }

  public listProfiles(): ProfileMetadata[] {
    const data = this.getRegistryData();
    return Object.values(data.profiles).filter((p) => p.status !== 'deleted');
  }

  public getProfile(id: string): ProfileMetadata | undefined {
    if (!isValidProfileId(id)) return undefined;
    const data = this.getRegistryData();
    return data.profiles[id];
  }

  public getProfileContext(id: string): ProfileContext | undefined {
    const profile = this.getProfile(id);
    if (!profile || profile.status === 'deleted') return undefined;
    const partition = resolveProfilePartition(profile.id);
    const isDefault = profile.id === this.getRegistryData().defaultProfileId;
    return createProfileContext(profile, partition, isDefault);
  }

  public getDefaultProfileContext(): ProfileContext {
    const data = this.getRegistryData();
    const ctx = this.getProfileContext(data.defaultProfileId);
    if (!ctx) {
      throw new Error(`[ProfileRegistry] Default profile '${data.defaultProfileId}' context not found.`);
    }
    return ctx;
  }

  public getActiveProfileContext(): ProfileContext {
    const data = this.getRegistryData();
    const ctx = this.getProfileContext(data.activeProfileId);
    if (!ctx) {
      return this.getDefaultProfileContext();
    }
    return ctx;
  }

  public setActiveProfile(id: string): ProfileContext {
    const profile = this.getProfile(id);
    if (!profile || profile.status !== 'active') {
      throw new Error(`[ProfileRegistry] Cannot set active profile to '${id}': profile not active or does not exist.`);
    }
    const data = this.getRegistryData();
    data.activeProfileId = id;
    data.lastUpdated = new Date().toISOString();
    if (this.autoSave) {
      this.writeRegistryAtomic(data);
    }
    return this.getActiveProfileContext();
  }

  public createProfile(name: string, options: Partial<ProfileMetadata> = {}): ProfileContext {
    const trimmedName = (name || '').trim();
    if (!trimmedName) {
      throw new Error('[ProfileRegistry] Profile name cannot be empty.');
    }

    const id = this.generateProfileId();
    const now = new Date().toISOString();

    const metadata: ProfileMetadata = validateProfileMetadata({
      id,
      name: trimmedName,
      createdAt: now,
      updatedAt: now,
      status: 'active',
      schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
      color: options.color,
      avatar: options.avatar,
      customData: options.customData,
    });

    const data = this.getRegistryData();
    data.profiles[id] = metadata;
    data.lastUpdated = now;

    if (this.autoSave) {
      this.writeRegistryAtomic(data);
    }

    return this.getProfileContext(id)!;
  }

  public updateProfile(
    id: string,
    updates: { name?: string; color?: string; avatar?: string; status?: ProfileStatus; customData?: Record<string, unknown> }
  ): ProfileContext {
    const existing = this.getProfile(id);
    if (!existing) {
      throw new Error(`[ProfileRegistry] Cannot update: profile '${id}' not found.`);
    }

    if (updates.status && !isValidStatusTransition(existing.status, updates.status)) {
      throw new Error(
        `[ProfileRegistry] Invalid status transition from '${existing.status}' to '${updates.status}'.`
      );
    }

    // Default profile cannot be deleted
    const data = this.getRegistryData();
    if (id === data.defaultProfileId && updates.status && updates.status !== 'active') {
      throw new Error('[ProfileRegistry] Default profile cannot be deleted or marked pending-deletion.');
    }

    const now = new Date().toISOString();
    const updatedMeta: ProfileMetadata = validateProfileMetadata({
      ...existing,
      name: updates.name !== undefined ? updates.name.trim() : existing.name,
      color: updates.color !== undefined ? updates.color : existing.color,
      avatar: updates.avatar !== undefined ? updates.avatar : existing.avatar,
      status: updates.status !== undefined ? updates.status : existing.status,
      customData: updates.customData !== undefined ? updates.customData : existing.customData,
      updatedAt: now,
    });

    data.profiles[id] = updatedMeta;
    data.lastUpdated = now;

    if (this.autoSave) {
      this.writeRegistryAtomic(data);
    }

    return this.getProfileContext(id)!;
  }

  public markPendingDeletion(id: string): void {
    this.updateProfile(id, { status: 'pending-deletion' });
  }

  public markDeleted(id: string): void {
    this.updateProfile(id, { status: 'deleted' });
  }
}

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { app } from 'electron';
import type { ProfileContext } from './schemas';
import { isValidProfileId } from './schemas';
import { storeManifestRegistry } from './store_manifest_registry';

export class StoreIncompatibleVersionError extends Error {
  constructor(public readonly storeKind: string, public readonly fileVersion: number, public readonly supportedVersion: number) {
    super(`Store '${storeKind}' on disk version (${fileVersion}) is incompatible with supported version (${supportedVersion}).`);
    this.name = 'StoreIncompatibleVersionError';
  }
}

export class StoreCorruptedError extends Error {
  constructor(public readonly storeKind: string, public readonly filePath: string, public readonly cause: unknown) {
    super(`Store '${storeKind}' at '${filePath}' is corrupted and could not be parsed: ${cause}`);
    this.name = 'StoreCorruptedError';
  }
}

export interface StoreFileEnvelope<T = unknown> {
  schemaVersion: number;
  kind: string;
  profileId: string;
  updatedAt: string;
  data: T;
}

export interface ProfileStoreHandle<T = unknown> {
  readonly storeKind: string;
  readonly profileId: string;
  readonly version: number;
  read(): Promise<T | null>;
  write(data: T): Promise<void>;
  update(updater: (current: T | null) => T): Promise<T>;
  close(): void;
  isClosed(): boolean;
}

export interface StorageFactoryOptions {
  baseDir?: string;
}

/**
 * Factory for creating and managing profile-scoped, atomic, versioned storage handles.
 * Guarantees strict directory isolation per profile ID.
 */
export class ProfileStorageFactory {
  private baseDir: string;
  private openHandles = new Map<string, Set<ProfileStoreHandle<any>>>();

  constructor(options: StorageFactoryOptions = {}) {
    this.baseDir = options.baseDir ?? this.getDefaultBaseDir();
  }

  private getDefaultBaseDir(): string {
    if (typeof app !== 'undefined' && app?.getPath) {
      try {
        return path.join(app.getPath('userData'), 'profiles');
      } catch {
        // Fall back to default
      }
    }
    return path.resolve(process.cwd(), 'user_data', 'profiles');
  }

  public getProfileDirectory(profileId: string): string {
    if (!isValidProfileId(profileId)) {
      throw new Error(`[ProfileStorageFactory] Invalid profile ID: '${profileId}'.`);
    }
    return path.join(this.baseDir, profileId);
  }

  public getStoreFilePath(profileId: string, storeKind: string): string {
    const profileDir = this.getProfileDirectory(profileId);
    return path.join(profileDir, `${storeKind}.json`);
  }

  /**
   * Opens a typed, profile-scoped storage handle.
   */
  public async openStore<T>(
    context: ProfileContext,
    storeKind: string,
    requestedVersion?: number
  ): Promise<ProfileStoreHandle<T>> {
    if (!context || !isValidProfileId(context.id)) {
      throw new Error('[ProfileStorageFactory] Cannot open store without valid ProfileContext.');
    }

    const manifest = storeManifestRegistry.getManifest(storeKind);
    if (!manifest) {
      throw new Error(
        `[ProfileStorageFactory] Store kind '${storeKind}' is not registered in StoreManifestRegistry.`
      );
    }

    const version = requestedVersion ?? manifest.version;
    if (version > manifest.version) {
      throw new StoreIncompatibleVersionError(storeKind, version, manifest.version);
    }

    const profileDir = this.getProfileDirectory(context.id);
    if (!fs.existsSync(profileDir)) {
      fs.mkdirSync(profileDir, { recursive: true });
    }

    const filePath = this.getStoreFilePath(context.id, storeKind);
    const backupPath = `${filePath}.bak`;
    let closed = false;

    const handle: ProfileStoreHandle<T> = {
      storeKind,
      profileId: context.id,
      version,
      isClosed: () => closed,
      close: () => {
        closed = true;
        const set = this.openHandles.get(context.id);
        if (set) {
          set.delete(handle);
          if (set.size === 0) {
            this.openHandles.delete(context.id);
          }
        }
      },
      read: async (): Promise<T | null> => {
        if (closed) throw new Error(`[ProfileStoreHandle] Handle for '${storeKind}' is closed.`);
        if (!fs.existsSync(filePath)) {
          return null;
        }

        try {
          const content = fs.readFileSync(filePath, 'utf-8');
          const envelope = JSON.parse(content) as StoreFileEnvelope<T>;

          if (!envelope || typeof envelope !== 'object' || envelope.schemaVersion === undefined) {
            throw new Error('Invalid envelope structure.');
          }
          if (manifest.requireMatchingEnvelopeIdentity && (envelope.kind !== storeKind || envelope.profileId !== context.id ||
              !Number.isSafeInteger(envelope.schemaVersion) || envelope.schemaVersion < 1)) {
            throw new Error('Store envelope identity does not match the requested profile and kind.');
          }

          if (envelope.schemaVersion > manifest.version) {
            throw new StoreIncompatibleVersionError(storeKind, envelope.schemaVersion, manifest.version);
          }

          // Run migration if file version is older than manifest version and migration exists
          if (envelope.schemaVersion < manifest.version && manifest.migrate) {
            const migratedData = await manifest.migrate(envelope.schemaVersion, envelope.data);
            const upgraded: StoreFileEnvelope<T> = {
              schemaVersion: manifest.version,
              kind: storeKind,
              profileId: context.id,
              updatedAt: new Date().toISOString(),
              data: migratedData as T,
            };
            this.writeAtomic(filePath, upgraded);
            return upgraded.data;
          }

          if (manifest.validate && !manifest.validate(envelope.data)) {
            throw new Error('Data validation failed against store schema validator.');
          }

          return envelope.data;
        } catch (error) {
          if (error instanceof StoreIncompatibleVersionError) {
            throw error;
          }
          // Attempt backup recovery if available
          if (manifest.recoverFromBackup !== false && fs.existsSync(backupPath)) {
            try {
              const backupContent = fs.readFileSync(backupPath, 'utf-8');
              const backupEnvelope = JSON.parse(backupContent) as StoreFileEnvelope<T>;
              if (backupEnvelope.kind !== storeKind || backupEnvelope.profileId !== context.id ||
                  typeof backupEnvelope.schemaVersion !== 'number' || backupEnvelope.schemaVersion > manifest.version) {
                throw new Error('Recovery backup metadata does not match the requested profile store.');
              }
              const recoveredData = backupEnvelope.schemaVersion < manifest.version && manifest.migrate
                ? await manifest.migrate(backupEnvelope.schemaVersion, backupEnvelope.data)
                : backupEnvelope.data;
              if (manifest.validate && !manifest.validate(recoveredData)) {
                throw new Error('Recovery backup failed store validation.');
              }
              const restoreTemp = `${filePath}.${process.pid}.restore.tmp`;
              fs.copyFileSync(backupPath, restoreTemp);
              fs.renameSync(restoreTemp, filePath);
              if (backupEnvelope.schemaVersion < manifest.version && manifest.migrate) {
                const upgraded: StoreFileEnvelope<T> = {
                  schemaVersion: manifest.version,
                  kind: storeKind,
                  profileId: context.id,
                  updatedAt: new Date().toISOString(),
                  data: recoveredData as T,
                };
                this.writeAtomic(filePath, upgraded);
              }
              console.warn(`[ProfileStorageFactory] Recovered '${storeKind}' from backup.`);
              return recoveredData as T;
            } catch {
              // Ignore corrupt backup and throw
            }
          }
          throw new StoreCorruptedError(storeKind, filePath, error);
        }
      },
      write: async (data: T): Promise<void> => {
        if (closed) throw new Error(`[ProfileStoreHandle] Handle for '${storeKind}' is closed.`);
        if (manifest.validate && !manifest.validate(data)) {
          throw new Error(`[ProfileStoreHandle] Data rejected by validator for store '${storeKind}'.`);
        }

        const envelope: StoreFileEnvelope<T> = {
          schemaVersion: manifest.version,
          kind: storeKind,
          profileId: context.id,
          updatedAt: new Date().toISOString(),
          data,
        };

        this.writeAtomic(filePath, envelope);
      },
      update: async (updater: (current: T | null) => T): Promise<T> => {
        const current = await handle.read();
        const next = updater(current);
        await handle.write(next);
        return next;
      },
    };

    let set = this.openHandles.get(context.id);
    if (!set) {
      set = new Set();
      this.openHandles.set(context.id, set);
    }
    set.add(handle);

    return handle;
  }

  private writeAtomic(filePath: string, envelope: unknown): void {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const backupPath = `${filePath}.bak`;
    if (fs.existsSync(filePath)) {
      const primaryBytes = fs.readFileSync(filePath);
      fs.copyFileSync(filePath, backupPath);
      const backupBytes = fs.readFileSync(backupPath);
      if (!primaryBytes.equals(backupBytes)) {
        throw new Error(`Refusing to replace '${filePath}' because its recovery backup did not verify.`);
      }
    }

    const tempPath = `${filePath}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const serialized = JSON.stringify(envelope, null, 2);

    try {
      fs.writeFileSync(tempPath, serialized, 'utf-8');
      fs.renameSync(tempPath, filePath);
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

  /**
   * Deterministically closes all open handles for the specified profile.
   */
  public closeAllHandlesForProfile(profileId: string): void {
    const handles = this.openHandles.get(profileId);
    if (handles) {
      for (const h of Array.from(handles)) {
        try {
          h.close();
        } catch {
          // Ignore close errors during bulk close
        }
      }
      this.openHandles.delete(profileId);
    }
  }

  /**
   * Enumerates all physical storage files and metrics for a profile.
   */
  public enumerateProfileResources(profileId: string): { files: string[]; totalSizeBytes: number } {
    const profileDir = this.getProfileDirectory(profileId);
    if (!fs.existsSync(profileDir)) {
      return { files: [], totalSizeBytes: 0 };
    }

    const fileNames = fs.readdirSync(profileDir);
    let totalSizeBytes = 0;
    const files: string[] = [];

    for (const name of fileNames) {
      const fullPath = path.join(profileDir, name);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) {
          files.push(fullPath);
          totalSizeBytes += stat.size;
        }
      } catch {
        // Skip unreadable files
      }
    }

    return { files, totalSizeBytes };
  }
}

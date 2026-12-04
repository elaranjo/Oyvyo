import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { ProfileContext, ProfileMigrationState, MigrationCheckpoint } from './schemas';
import type { ProfileStorageFactory } from './storage_factory';
import { safeErrorNameForLog } from '../security/log_redaction';

export interface LegacyStoreAdapter {
  domain: string;
  sourceFilePath: string;
  targetStoreKind: string;
  transformAndValidate?: (legacyData: unknown) => unknown;
}

export interface MigrationCoordinatorOptions {
  userDataDir?: string;
  storageFactory: ProfileStorageFactory;
}

/**
 * Coordinates idempotent migration of legacy global data into the initial Default profile.
 * Records per-domain checkpoints, validates data copies, preserves legacy sources,
 * and allows safe rollback without deleting source files.
 */
export class DefaultMigrationCoordinator {
  private userDataDir: string;
  private storageFactory: ProfileStorageFactory;
  private adapters = new Map<string, LegacyStoreAdapter>();

  constructor(options: MigrationCoordinatorOptions) {
    this.userDataDir = options.userDataDir ?? process.cwd();
    this.storageFactory = options.storageFactory;
  }

  /**
   * Registers an adapter for a legacy data store without importing feature domains.
   */
  public registerLegacyAdapter(adapter: LegacyStoreAdapter): void {
    if (!adapter.domain || typeof adapter.domain !== 'string') {
      throw new Error('[DefaultMigrationCoordinator] Invalid domain in legacy adapter.');
    }
    this.adapters.set(adapter.domain, adapter);
  }

  public getMigrationStateFilePath(defaultProfile: ProfileContext): string {
    const profileDir = this.storageFactory.getProfileDirectory(defaultProfile.id);
    return path.join(profileDir, 'migration.json');
  }

  public readMigrationState(defaultProfile: ProfileContext): ProfileMigrationState | null {
    const filePath = this.getMigrationStateFilePath(defaultProfile);
    if (!fs.existsSync(filePath)) {
      return null;
    }
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(raw) as ProfileMigrationState;
    } catch (err) {
      console.warn('[DefaultMigrationCoordinator] Failed to read migration state:', safeErrorNameForLog(err));
      return null;
    }
  }

  public saveMigrationState(defaultProfile: ProfileContext, state: ProfileMigrationState): void {
    const filePath = this.getMigrationStateFilePath(defaultProfile);
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const temp = `${filePath}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(temp, filePath);
  }

  /**
   * Executes the migration for the Default profile across all registered legacy adapters.
   */
  public async migrateDefaultProfile(defaultProfile: ProfileContext): Promise<ProfileMigrationState> {
    let state = this.readMigrationState(defaultProfile);
    const now = new Date().toISOString();

    if (!state) {
      state = {
        profileId: defaultProfile.id,
        version: 1,
        status: 'in-progress',
        checkpoints: {},
        startedAt: now,
      };
      this.saveMigrationState(defaultProfile, state);
    } else if (state.status === 'completed') {
      return state;
    }

    // Process each registered adapter
    for (const [domain, adapter] of this.adapters.entries()) {
      const existingCheckpoint = state.checkpoints[domain];
      if (existingCheckpoint && existingCheckpoint.status === 'completed') {
        continue; // Already migrated idempotently
      }

      const checkpoint: MigrationCheckpoint = {
        domain,
        version: 1,
        status: 'pending',
      };
      state.checkpoints[domain] = checkpoint;

      try {
        if (fs.existsSync(adapter.sourceFilePath)) {
          const rawSource = fs.readFileSync(adapter.sourceFilePath, 'utf-8');
          let parsedData: unknown;
          try {
            parsedData = JSON.parse(rawSource);
          } catch (e) {
            throw new Error(`Legacy file '${adapter.sourceFilePath}' is corrupted: ${e}`);
          }

          const transformed = adapter.transformAndValidate
            ? adapter.transformAndValidate(parsedData)
            : parsedData;

          // Write to target profile store
          const handle = await this.storageFactory.openStore(defaultProfile, adapter.targetStoreKind);
          await handle.write(transformed);
          handle.close();

          const checksum = crypto.createHash('sha256').update(rawSource).digest('hex');
          checkpoint.status = 'completed';
          checkpoint.completedAt = new Date().toISOString();
          checkpoint.checksum = checksum;
          checkpoint.itemCount = Array.isArray(transformed) ? transformed.length : 1;
        } else {
          // Source file does not exist (e.g. fresh install or feature never saved)
          checkpoint.status = 'completed';
          checkpoint.completedAt = new Date().toISOString();
          checkpoint.itemCount = 0;
        }
      } catch (err: any) {
        checkpoint.status = 'failed';
        checkpoint.error = String(err?.message || err);
        state.status = 'failed';
        state.error = `Domain '${domain}' migration failed: ${checkpoint.error}`;
        this.saveMigrationState(defaultProfile, state);
        throw err;
      }

      this.saveMigrationState(defaultProfile, state);
    }

    state.status = 'completed';
    state.completedAt = new Date().toISOString();
    this.saveMigrationState(defaultProfile, state);
    return state;
  }
}

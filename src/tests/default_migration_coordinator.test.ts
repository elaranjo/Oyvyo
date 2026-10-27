import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { DefaultMigrationCoordinator } from '../profiles/default_migration_coordinator';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext, validateProfileMetadata, CURRENT_PROFILE_SCHEMA_VERSION } from '../profiles/schemas';

describe('Profile Foundation - DefaultMigrationCoordinator (Tasks 4.1, 4.2, 4.3, 4.4)', () => {
  let tempDir: string;
  let factory: ProfileStorageFactory;
  let coordinator: DefaultMigrationCoordinator;

  const defaultProfile = createProfileContext(
    validateProfileMetadata({
      id: 'prof_default_mig001',
      name: 'Default',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'active',
      schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
    }),
    'persist:profile-prof_default_mig001',
    true
  );

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'default-mig-test-'));
    factory = new ProfileStorageFactory({ baseDir: tempDir });
    coordinator = new DefaultMigrationCoordinator({
      userDataDir: tempDir,
      storageFactory: factory,
    });

    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();
    storeManifestRegistry.registerStore({ kind: 'settings', version: 1 });
    storeManifestRegistry.registerStore({ kind: 'history', version: 1 });
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  it('handles fresh install with no legacy files cleanly', async () => {
    coordinator.registerLegacyAdapter({
      domain: 'settings',
      sourceFilePath: path.join(tempDir, 'nonexistent_settings.json'),
      targetStoreKind: 'settings',
    });

    const state = await coordinator.migrateDefaultProfile(defaultProfile);
    expect(state.status).toBe('completed');
    expect(state.checkpoints.settings.status).toBe('completed');
    expect(state.checkpoints.settings.itemCount).toBe(0);
  });

  it('migrates legacy stores, calculates checksums, and preserves original legacy files', async () => {
    const legacySettingsFile = path.join(tempDir, 'settings.json');
    const legacyHistoryFile = path.join(tempDir, 'history.json');

    fs.writeFileSync(legacySettingsFile, JSON.stringify({ theme: 'dark', language: 'pt-BR' }), 'utf-8');
    fs.writeFileSync(legacyHistoryFile, JSON.stringify(['https://oyvyo.browser']), 'utf-8');

    coordinator.registerLegacyAdapter({
      domain: 'settings',
      sourceFilePath: legacySettingsFile,
      targetStoreKind: 'settings',
    });
    coordinator.registerLegacyAdapter({
      domain: 'history',
      sourceFilePath: legacyHistoryFile,
      targetStoreKind: 'history',
    });

    const state = await coordinator.migrateDefaultProfile(defaultProfile);
    expect(state.status).toBe('completed');
    expect(state.checkpoints.settings.status).toBe('completed');
    expect(state.checkpoints.settings.checksum).toBeDefined();
    expect(state.checkpoints.history.status).toBe('completed');

    // Verify target profile store has the data
    const handle = await factory.openStore<any>(defaultProfile, 'settings');
    const settingsData = await handle.read();
    expect(settingsData.theme).toBe('dark');
    handle.close();

    // Verify original legacy files were preserved
    expect(fs.existsSync(legacySettingsFile)).toBe(true);
    expect(fs.existsSync(legacyHistoryFile)).toBe(true);
  });

  it('is idempotent on subsequent executions without duplicating or re-executing completed domains', async () => {
    const legacySettingsFile = path.join(tempDir, 'settings.json');
    fs.writeFileSync(legacySettingsFile, JSON.stringify({ theme: 'dark' }), 'utf-8');

    coordinator.registerLegacyAdapter({
      domain: 'settings',
      sourceFilePath: legacySettingsFile,
      targetStoreKind: 'settings',
    });

    const state1 = await coordinator.migrateDefaultProfile(defaultProfile);
    expect(state1.status).toBe('completed');

    // Run a second time
    const state2 = await coordinator.migrateDefaultProfile(defaultProfile);
    expect(state2.status).toBe('completed');
    expect(state2.completedAt).toBe(state1.completedAt);
  });

  it('halts safely on corrupted legacy domain and allows rollback/retry without corrupting state', async () => {
    const corruptedFile = path.join(tempDir, 'corrupted_settings.json');
    fs.writeFileSync(corruptedFile, '{ INVALID_JSON_SYNTAX', 'utf-8');

    coordinator.registerLegacyAdapter({
      domain: 'settings',
      sourceFilePath: corruptedFile,
      targetStoreKind: 'settings',
    });

    await expect(coordinator.migrateDefaultProfile(defaultProfile)).rejects.toThrow(/is corrupted/);

    const savedState = coordinator.readMigrationState(defaultProfile);
    expect(savedState?.status).toBe('failed');
    expect(savedState?.checkpoints.settings.status).toBe('failed');
    expect(fs.existsSync(corruptedFile)).toBe(true);
  });
});

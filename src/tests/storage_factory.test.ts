import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  ProfileStorageFactory,
  StoreIncompatibleVersionError,
} from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext, validateProfileMetadata, CURRENT_PROFILE_SCHEMA_VERSION } from '../profiles/schemas';

describe('Profile Foundation - ProfileStorageFactory (Tasks 3.2, 3.3, 3.4)', () => {
  let tempDir: string;
  let factory: ProfileStorageFactory;

  const profileA = createProfileContext(
    validateProfileMetadata({
      id: 'prof_storageuser_aaa1',
      name: 'User A',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'active',
      schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
    }),
    'persist:profile-prof_storageuser_aaa1',
    true
  );

  const profileB = createProfileContext(
    validateProfileMetadata({
      id: 'prof_storageuser_bbb2',
      name: 'User B',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'active',
      schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
    }),
    'persist:profile-prof_storageuser_bbb2',
    false
  );

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-storage-test-'));
    factory = new ProfileStorageFactory({ baseDir: tempDir });

    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();
    storeManifestRegistry.registerStore({
      kind: 'history',
      version: 1,
    });
    storeManifestRegistry.registerStore({
      kind: 'bookmarks',
      version: 2,
      migrate: (fromVer, data) => {
        if (fromVer === 1 && Array.isArray(data)) {
          return data.map((item: any) => ({ ...item, tags: [] }));
        }
        return data;
      },
    });
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  it('isolates data between two profiles opening the same store kind', async () => {
    const handleA = await factory.openStore<string[]>(profileA, 'history');
    const handleB = await factory.openStore<string[]>(profileB, 'history');

    await handleA.write(['https://site-a.com']);
    await handleB.write(['https://site-b.com']);

    const dataA = await handleA.read();
    const dataB = await handleB.read();

    expect(dataA).toEqual(['https://site-a.com']);
    expect(dataB).toEqual(['https://site-b.com']);

    // Check physical file separation
    const fileA = factory.getStoreFilePath(profileA.id, 'history');
    const fileB = factory.getStoreFilePath(profileB.id, 'history');
    expect(fileA).not.toBe(fileB);
    expect(fs.existsSync(fileA)).toBe(true);
    expect(fs.existsSync(fileB)).toBe(true);

    handleA.close();
    handleB.close();
  });

  it('migrates older schema version to current version transparently', async () => {
    // Write legacy version 1 envelope manually
    const file = factory.getStoreFilePath(profileA.id, 'bookmarks');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 1,
        kind: 'bookmarks',
        profileId: profileA.id,
        updatedAt: new Date().toISOString(),
        data: [{ id: 'b1', url: 'https://example.com' }],
      })
    );

    const handle = await factory.openStore<any[]>(profileA, 'bookmarks');
    const data = await handle.read();

    expect(data).toHaveLength(1);
    expect(data![0].tags).toEqual([]); // Migrated by version 2 migration function
    handle.close();
  });

  it('throws StoreIncompatibleVersionError when store file version exceeds manifest version', async () => {
    const file = factory.getStoreFilePath(profileA.id, 'history');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({
        schemaVersion: 99,
        kind: 'history',
        profileId: profileA.id,
        updatedAt: new Date().toISOString(),
        data: ['future data'],
      })
    );

    const handle = await factory.openStore<any[]>(profileA, 'history');
    await expect(handle.read()).rejects.toThrow(StoreIncompatibleVersionError);
    handle.close();
  });

  it('recovers from backup file when primary store file is corrupted', async () => {
    const handle = await factory.openStore<string[]>(profileA, 'history');
    await handle.write(['https://site-initial.com']);
    await handle.write(['https://site-updated.com']); // Generates .bak

    const file = factory.getStoreFilePath(profileA.id, 'history');
    fs.writeFileSync(file, 'CORRUPTED NON-JSON CONTENT');

    const recovered = await handle.read();
    expect(recovered).toEqual(['https://site-initial.com']);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).data).toEqual(['https://site-initial.com']);
    await handle.write(['https://site-after-recovery.com']);
    expect(await handle.read()).toEqual(['https://site-after-recovery.com']);
    handle.close();
  });

  it('deterministically closes all handles for a profile and enumerates resources', async () => {
    const handle1 = await factory.openStore<string[]>(profileA, 'history');
    const handle2 = await factory.openStore<any[]>(profileA, 'bookmarks');

    await handle1.write(['https://example.com']);
    await handle2.write([{ id: 'b1' }]);

    const resources = factory.enumerateProfileResources(profileA.id);
    expect(resources.files.length).toBeGreaterThanOrEqual(2);
    expect(resources.totalSizeBytes).toBeGreaterThan(0);

    factory.closeAllHandlesForProfile(profileA.id);
    expect(handle1.isClosed()).toBe(true);
    expect(handle2.isClosed()).toBe(true);

    await expect(handle1.read()).rejects.toThrow(/Handle for 'history' is closed/);
  });
});

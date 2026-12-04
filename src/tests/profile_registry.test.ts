import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { ProfileRegistry } from '../profiles/profile_registry';

describe('Profile Foundation - Profile Registry (Task 1.3)', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-reg-test-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  it('initializes a fresh registry with Default profile and persists profiles.json', async () => {
    const registry = new ProfileRegistry({ storageDir: tempDir });
    const data = await registry.initialize('Main Profile');

    expect(data.version).toBe(1);
    expect(data.defaultProfileId).toBeDefined();
    expect(data.activeProfileId).toBe(data.defaultProfileId);
    expect(data.profiles[data.defaultProfileId].name).toBe('Main Profile');

    const filePath = path.join(tempDir, 'profiles.json');
    expect(fs.existsSync(filePath)).toBe(true);

    const defaultCtx = registry.getDefaultProfileContext();
    expect(defaultCtx.id).toBe(data.defaultProfileId);
    expect(defaultCtx.name).toBe('Main Profile');
    expect(defaultCtx.isDefault).toBe(true);
    expect(defaultCtx.partition).toBe(`persist:profile-${data.defaultProfileId}`);
  });

  it('recovers from backup file when primary profiles.json is corrupted', async () => {
    const registry1 = new ProfileRegistry({ storageDir: tempDir });
    const initial = await registry1.initialize('Default');

    // Create a secondary profile to trigger backup save
    const profile2 = registry1.createProfile('Work Profile');
    expect(profile2.name).toBe('Work Profile');

    const primaryFile = path.join(tempDir, 'profiles.json');
    const backupFile = path.join(tempDir, 'profiles.json.bak');
    expect(fs.existsSync(backupFile)).toBe(true);

    // Corrupt primary file
    fs.writeFileSync(primaryFile, '{ invalid json corrupted content !!', 'utf-8');

    // Load with new instance
    const registry2 = new ProfileRegistry({ storageDir: tempDir });
    const recovered = await registry2.initialize();

    expect(recovered.profiles[initial.defaultProfileId]).toBeDefined();
    expect(registry2.getProfile(initial.defaultProfileId)?.name).toBe('Default');
  });

  it('redacts registry exception details from recovery logs', async () => {
    const secret = 'PRIVATE_REGISTRY_PATH_TOKEN_9044';
    const registry = new ProfileRegistry({ storageDir: tempDir });
    await registry.initialize();
    fs.writeFileSync(path.join(tempDir, 'profiles.json'), '{}', 'utf-8');
    fs.writeFileSync(path.join(tempDir, 'profiles.json.bak'), '{}', 'utf-8');
    vi.spyOn(registry as any, 'readRegistryFile').mockImplementationOnce(() => { throw new Error(`primary ${secret}`); })
      .mockImplementationOnce(() => { throw new Error(`backup ${secret}`); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(registry.initialize()).rejects.toThrow('Failed to recover profiles registry.');
      expect(JSON.stringify([...warn.mock.calls, ...error.mock.calls])).not.toContain(secret);
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });

  it('creates and lists multiple independent profiles with opaque IDs', async () => {
    const registry = new ProfileRegistry({ storageDir: tempDir });
    await registry.initialize();

    const prof1 = registry.createProfile('Development', { color: '#ff0000' });
    const prof2 = registry.createProfile('Personal', { color: '#00ff00' });

    expect(prof1.id).not.toBe(prof2.id);
    expect(prof1.name).toBe('Development');
    expect(prof2.name).toBe('Personal');

    const list = registry.listProfiles();
    expect(list).toHaveLength(3); // Default + 2 new
  });

  it('updates profile metadata and rejects invalid status transitions', async () => {
    const registry = new ProfileRegistry({ storageDir: tempDir });
    await registry.initialize();

    const prof = registry.createProfile('Old Name');
    const updated = registry.updateProfile(prof.id, { name: 'New Name' });
    expect(updated.name).toBe('New Name');

    // Transition to pending-deletion then deleted
    registry.markPendingDeletion(prof.id);
    expect(registry.getProfile(prof.id)?.status).toBe('pending-deletion');

    registry.markDeleted(prof.id);
    expect(registry.getProfile(prof.id)?.status).toBe('deleted');

    // Trying to resurrect deleted profile throws
    expect(() => registry.updateProfile(prof.id, { status: 'active' })).toThrow(/Invalid status transition/);
  });

  it('prevents deletion of the Default profile', async () => {
    const registry = new ProfileRegistry({ storageDir: tempDir });
    const data = await registry.initialize();

    expect(() => registry.markPendingDeletion(data.defaultProfileId)).toThrow(
      /Default profile cannot be deleted/
    );
  });
});

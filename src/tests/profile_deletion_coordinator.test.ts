import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  ProfileRegistry,
  ProfileStorageFactory,
  WindowContextRegistry,
} from '../profiles';
import { ProfileDeletionCoordinator } from '../profiles/profile_deletion_coordinator';

describe('Task 4.2: Profile Deletion Orchestration', () => {
  let tempDir: string;
  let registry: ProfileRegistry;
  let storageFactory: ProfileStorageFactory;
  let windowRegistry: WindowContextRegistry;
  let coordinator: ProfileDeletionCoordinator;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deletion-test-'));
    registry = new ProfileRegistry({ storageDir: path.join(tempDir, 'reg') });
    await registry.initialize('Default');

    storageFactory = new ProfileStorageFactory({ baseDir: path.join(tempDir, 'storage') });
    windowRegistry = new WindowContextRegistry();
    coordinator = new ProfileDeletionCoordinator(registry, storageFactory, windowRegistry);
  });

  afterEach(() => {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('prevents deletion of the Default profile', async () => {
    const defaultCtx = registry.getDefaultProfileContext();
    const result = await coordinator.deleteProfile(defaultCtx.id);

    expect(result.success).toBe(false);
    expect(result.code).toBe('DEFAULT_PROFILE_PROTECTED');
    expect(result.error).toContain('Default profile cannot be deleted');

    // Default profile remains active
    const meta = registry.getProfile(defaultCtx.id);
    expect(meta?.status).toBe('active');
  });

  it('blocks deletion when the profile has active open windows', async () => {
    const customProfile = registry.createProfile('Work Profile');
    const mockWindow: any = {
      isDestroyed: () => false,
      webContents: { isDestroyed: () => false, id: 101 },
      on: () => {},
    };

    // Bind window to custom profile
    windowRegistry.bindWindow(mockWindow, customProfile);

    // Attempt deletion
    const result = await coordinator.deleteProfile(customProfile.id);
    expect(result.success).toBe(false);
    expect(result.code).toBe('WINDOWS_OPEN');
    expect(result.openWindowCount).toBe(1);
    expect(result.error).toContain('Cannot delete profile while 1 window(s) are open');

    // Profile remains active
    const meta = registry.getProfile(customProfile.id);
    expect(meta?.status).toBe('active');
  });

  it('completes full deletion flow when profile is inactive', async () => {
    const customProfile = registry.createProfile('Personal Profile');
    const profileDir = storageFactory.getProfileDirectory(customProfile.id);
    fs.mkdirSync(profileDir, { recursive: true });
    fs.writeFileSync(path.join(profileDir, 'test_file.txt'), 'some data');

    expect(fs.existsSync(profileDir)).toBe(true);

    const result = await coordinator.deleteProfile(customProfile.id);
    expect(result.success).toBe(true);
    expect(result.profileId).toBe(customProfile.id);

    // Profile is marked as deleted in registry
    const meta = registry.getProfile(customProfile.id);
    expect(meta?.status).toBe('deleted');

    // Storage directory is removed
    expect(fs.existsSync(profileDir)).toBe(false);

    // listProfiles does not return deleted profile
    const activeProfiles = registry.listProfiles();
    expect(activeProfiles.find((p) => p.id === customProfile.id)).toBeUndefined();
  });
});

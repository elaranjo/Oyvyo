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
  it('awaits the writer barrier and shares concurrent deletion before removing any storage',async()=>{
    const profile=registry.createProfile('Writer owner'),directory=storageFactory.getProfileDirectory(profile.id);fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(path.join(directory,'retained'),'value');
    let release!:()=>void;let calls=0;
    coordinator=new ProfileDeletionCoordinator(registry,storageFactory,windowRegistry,async(context)=>{
      calls++;expect(context.status).toBe('pending-deletion');expect(fs.existsSync(directory)).toBe(true);await new Promise<void>(resolve=>{release=resolve;});
    });
    const first=coordinator.deleteProfile(profile.id),second=coordinator.deleteProfile(profile.id);expect(second).toBe(first);expect(calls).toBe(1);expect(fs.existsSync(directory)).toBe(true);
    release();expect((await first).success).toBe(true);expect(fs.existsSync(directory)).toBe(false);
  });
  it('retains the directory and pending-deletion state after a writer failure, then permits retry',async()=>{
    const profile=registry.createProfile('Writer retry'),directory=storageFactory.getProfileDirectory(profile.id);fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(path.join(directory,'retained'),'value');
    let fail=true;
    coordinator=new ProfileDeletionCoordinator(registry,storageFactory,windowRegistry,async()=>{if(fail)throw new Error('SECRET_PATH');});
    const result=await coordinator.deleteProfile(profile.id);expect(result.code).toBe('CLEANUP_FAILED');expect(result.error).not.toContain('SECRET_PATH');expect(registry.getProfile(profile.id)?.status).toBe('pending-deletion');expect(fs.existsSync(directory)).toBe(true);
    fail=false;expect((await coordinator.deleteProfile(profile.id)).success).toBe(true);expect(fs.existsSync(directory)).toBe(false);
  });
  it('rechecks windows after the asynchronous writer barrier before removing storage',async()=>{
    const profile=registry.createProfile('Window race'),directory=storageFactory.getProfileDirectory(profile.id);fs.mkdirSync(directory,{recursive:true});
    coordinator=new ProfileDeletionCoordinator(registry,storageFactory,windowRegistry,async()=>{
      windowRegistry.bindWindow({id:777,isDestroyed:()=>false,webContents:{id:777,isDestroyed:()=>false},on:()=>{}} as any,profile);
    });
    expect((await coordinator.deleteProfile(profile.id)).success).toBe(false);expect(fs.existsSync(directory)).toBe(true);
  });
  it('rechecks profile state after the barrier and retains storage if deletion was cancelled',async()=>{
    const profile=registry.createProfile('Cancellation race'),directory=storageFactory.getProfileDirectory(profile.id);fs.mkdirSync(directory,{recursive:true});
    coordinator=new ProfileDeletionCoordinator(registry,storageFactory,windowRegistry,async()=>{registry.updateProfile(profile.id,{status:'active'});});
    expect((await coordinator.deleteProfile(profile.id)).success).toBe(false);expect(fs.existsSync(directory)).toBe(true);expect(registry.getProfile(profile.id)?.status).toBe('active');
  });

});

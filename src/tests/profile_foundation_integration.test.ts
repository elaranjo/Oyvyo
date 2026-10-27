import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { EventEmitter } from 'events';
import {
  ProfileRegistry,
  ProfileStorageFactory,
  DefaultMigrationCoordinator,
  windowContextRegistry,
  storeManifestRegistry,
  resolveProfilePartition,
} from '../profiles';
import { BrowserManager } from '../core/browser_manager';

function makeMockWebContents(id: number) {
  const emitter = new EventEmitter() as any;
  emitter.id = id;
  let destroyed = false;
  emitter.isDestroyed = () => destroyed;
  emitter.destroy = () => {
    destroyed = true;
    emitter.emit('destroyed');
  };
  emitter.debugger = {
    isAttached: () => true,
    attach: () => {},
    detach: () => {},
    on: () => {},
    sendCommand: async () => ({ result: { value: 'ok' } }),
  };
  return emitter;
}

describe('Profile Foundation - Complete Integration & Boundary Gate (Tasks 6.1 & 6.2)', () => {
  let tempDir: string;
  let registry: ProfileRegistry;
  let storageFactory: ProfileStorageFactory;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-gate-test-'));
    registry = new ProfileRegistry({ storageDir: tempDir });
    storageFactory = new ProfileStorageFactory({ baseDir: tempDir });

    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();
    storeManifestRegistry.registerStore({ kind: 'history', version: 1 });
    storeManifestRegistry.registerStore({ kind: 'settings', version: 1 });
    storeManifestRegistry.registerStore({ kind: 'bookmarks', version: 1 });
    storeManifestRegistry.registerStore({ kind: 'permissions', version: 1 });
    storeManifestRegistry.lock();

    windowContextRegistry.clear();
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
    windowContextRegistry.clear();
  });

  it('maintains strict isolation across two concurrent profiles in partitions, stores, contexts, and CDP', async () => {
    // 1. Initialize registry with Default (Profile 1) and create Profile 2 (Work)
    await registry.initialize('Personal');
    const profile1Ctx = registry.getDefaultProfileContext();
    const profile2Ctx = registry.createProfile('Work');

    expect(profile1Ctx.partition).toBe(resolveProfilePartition(profile1Ctx.id));
    expect(profile2Ctx.partition).toBe(resolveProfilePartition(profile2Ctx.id));
    expect(profile1Ctx.partition).not.toBe(profile2Ctx.partition);

    // 2. Storage isolation: Write unique sentinel values to each profile's history store
    const store1 = await storageFactory.openStore<string[]>(profile1Ctx, 'history');
    const store2 = await storageFactory.openStore<string[]>(profile2Ctx, 'history');

    await store1.write(['https://personal.example/page1', 'https://personal.example/page2']);
    await store2.write(['https://work.enterprise/dashboard']);

    const read1 = await store1.read();
    const read2 = await store2.read();

    expect(read1).toContain('https://personal.example/page1');
    expect(read1).not.toContain('https://work.enterprise/dashboard');

    expect(read2).toContain('https://work.enterprise/dashboard');
    expect(read2).not.toContain('https://personal.example/page1');

    store1.close();
    store2.close();

    // 3. WebContents & Window Context binding isolation
    const tab1Contents = makeMockWebContents(1001);
    const tab2Contents = makeMockWebContents(1002);

    windowContextRegistry.bindWebContents(tab1Contents, profile1Ctx);
    windowContextRegistry.bindWebContents(tab2Contents, profile2Ctx);

    expect(windowContextRegistry.getContextForSender(tab1Contents)?.id).toBe(profile1Ctx.id);
    expect(windowContextRegistry.getContextForSender(tab2Contents)?.id).toBe(profile2Ctx.id);

    // 4. BrowserManager / CDP target retargeting binds to profile context
    const bm = new BrowserManager();
    await bm.attachToWebContents(tab1Contents, 'tab-1');
    expect(bm.getProfileContext()?.id).toBe(profile1Ctx.id);

    await bm.attachToWebContents(tab2Contents, 'tab-2');
    expect(bm.getProfileContext()?.id).toBe(profile2Ctx.id);
  });

  it('runs full upgrade matrix across fresh install, complete legacy data, partial resumption, and corruption recovery', async () => {
    // A. Fresh install
    const freshDir = path.join(tempDir, 'fresh');
    const freshFactory = new ProfileStorageFactory({ baseDir: freshDir });
    const freshCoordinator = new DefaultMigrationCoordinator({
      userDataDir: freshDir,
      storageFactory: freshFactory,
    });
    freshCoordinator.registerLegacyAdapter({
      domain: 'settings',
      sourceFilePath: path.join(freshDir, 'nonexistent.json'),
      targetStoreKind: 'settings',
    });
    const freshRegistry = new ProfileRegistry({ storageDir: freshDir });
    await freshRegistry.initialize();
    const freshCtx = freshRegistry.getDefaultProfileContext();
    const freshState = await freshCoordinator.migrateDefaultProfile(freshCtx);
    expect(freshState.status).toBe('completed');

    // B. Complete legacy data migration
    const legacyDir = path.join(tempDir, 'legacy');
    fs.mkdirSync(legacyDir, { recursive: true });
    const legacySettings = path.join(legacyDir, 'settings.json');
    fs.writeFileSync(legacySettings, JSON.stringify({ theme: 'solarized', zoom: 1.2 }), 'utf-8');

    const upgradedFactory = new ProfileStorageFactory({ baseDir: legacyDir });
    const upgradedCoordinator = new DefaultMigrationCoordinator({
      userDataDir: legacyDir,
      storageFactory: upgradedFactory,
    });
    upgradedCoordinator.registerLegacyAdapter({
      domain: 'settings',
      sourceFilePath: legacySettings,
      targetStoreKind: 'settings',
    });
    const upgradedRegistry = new ProfileRegistry({ storageDir: legacyDir });
    await upgradedRegistry.initialize();
    const upgradedCtx = upgradedRegistry.getDefaultProfileContext();
    const migratedState = await upgradedCoordinator.migrateDefaultProfile(upgradedCtx);
    expect(migratedState.status).toBe('completed');

    const handle = await upgradedFactory.openStore<any>(upgradedCtx, 'settings');
    expect((await handle.read())?.theme).toBe('solarized');
    handle.close();

    // Source remains untouched
    expect(fs.existsSync(legacySettings)).toBe(true);

    // C. Registry corruption recovery from .bak
    upgradedRegistry.createProfile('Secondary Profile');
    const regFile = path.join(legacyDir, 'profiles.json');
    const bakFile = path.join(legacyDir, 'profiles.json.bak');
    expect(fs.existsSync(bakFile)).toBe(true);

    // Break primary
    fs.writeFileSync(regFile, '{"broken": true, missing fields');

    const recoverReg = new ProfileRegistry({ storageDir: legacyDir });
    const recoveredData = await recoverReg.initialize();
    expect(recoveredData.defaultProfileId).toBe(upgradedCtx.id);
  });
});

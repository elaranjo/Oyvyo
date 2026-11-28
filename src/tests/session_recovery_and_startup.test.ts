import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext } from '../profiles/schemas';
import { SessionStore, registerSessionStoreManifests } from '../session/session_store';
import { SessionCoordinator } from '../session/session_coordinator';
import { StartupCoordinator } from '../profiles/startup_coordinator';

describe('Startup and Crash Recovery (Group 5)', () => {
  let tmpDir: string;
  let storageFactory: ProfileStorageFactory;

  const profileContext1 = createProfileContext(
    {
      id: 'profile-startup-1',
      name: 'Startup User',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:startup1',
    true
  );

  beforeEach(() => {
    storeManifestRegistry.unlockForTesting();
    registerSessionStoreManifests();

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sess-startup-test-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
  });

  afterEach(() => {
    storageFactory.closeAllHandlesForProfile(profileContext1.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  it('restores the complete session or only its pinned tabs before opening startup pages', async () => {
    const openedTabs: string[] = [];
    const sessionCoordinator = new SessionCoordinator({
      storageFactory,
      tabRestoreHandler: {
        openTab: async (url) => {
          openedTabs.push(url);
          return 'tab-' + Date.now();
        },
      },
    });
    await sessionCoordinator.initializeForProfile(profileContext1);

    const store = await sessionCoordinator.getStoreForProfile(profileContext1.id);
    await store.saveSnapshot([
      {
        id: 'win-restored',
        tabs: [
          { id: 't1', url: 'https://saved-page-1.com', title: 'Page 1' },
          { id: 't2', url: 'https://saved-page-2.com', title: 'Page 2', pinned: true },
        ],
        activeTabIndex: 1,
      },
    ]);

    const startupCoordinator = new StartupCoordinator();
    startupCoordinator.registerSessionRestoreProvider(sessionCoordinator);
    startupCoordinator.registerNewTabProvider({
      openNewTab: async (ctx, url) => {
        openedTabs.push(url || 'https://www.google.com');
      },
    });

    // 1. Restore mode
    const res1 = await startupCoordinator.dispatchStartup(profileContext1, {
      startup: { mode: 'restore', homePages: [] },
      search: { defaultEngineId: 'google' },
      privacy: { clearHistoryOnExit: false },
    } as any);

    expect(res1.mode).toBe('restore');
    expect(res1.resolvedAction).toBe('restore');
    expect(res1.restoredCount).toBe(2);
    expect(openedTabs).toEqual(['https://saved-page-1.com/', 'https://saved-page-2.com/']);

    // 2. Home-pages mode
    openedTabs.length = 0;
    const res2 = await startupCoordinator.dispatchStartup(profileContext1, {
      startup: { mode: 'home-pages', homePages: ['https://homepage.com'] },
      search: { defaultEngineId: 'google' },
      privacy: { clearHistoryOnExit: false },
    } as any);
    expect(res2.mode).toBe('home-pages');
    expect(openedTabs).toEqual(['https://saved-page-2.com/', 'https://homepage.com']);

    // 3. New-tab mode
    openedTabs.length = 0;
    const res3 = await startupCoordinator.dispatchStartup(profileContext1, {
      startup: { mode: 'new-tab', homePages: [] },
      search: { defaultEngineId: 'google' },
      privacy: { clearHistoryOnExit: false },
    } as any);
    expect(res3.mode).toBe('new-tab');
    expect(openedTabs).toEqual(['https://saved-page-2.com/', 'https://www.google.com']);

    sessionCoordinator.close();
  });

  it('5.2: Isolates invalid tab URLs during snapshot restoration without failing valid tabs', async () => {
    const sessionStore = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await sessionStore.initialize();

    await sessionStore.saveSnapshot([
      {
        id: 'win-mixed',
        tabs: [
          { id: 't1', url: 'https://valid-one.com', title: 'Valid 1' },
          { id: 't2', url: 'javascript:alert(1)', title: 'Malicious' },
          { id: 't3', url: 'https://valid-two.com', title: 'Valid 2' },
        ],
        activeTabIndex: 2,
      },
    ]);

    const snap = await sessionStore.getLatestSnapshot();
    expect(snap).not.toBeNull();
    // During serialization or load, javascript: should have been stripped or filtered
    expect(snap?.windows[0].tabs.some((t) => t.url.startsWith('javascript:'))).toBe(false);
    expect(snap?.windows[0].tabs.length).toBe(2);

    sessionStore.close();
  });

  it('stops crash recovery when the owner window closes between restored tabs', async () => {
    const openedTabs: string[] = [];
    const sessionCoordinator = new SessionCoordinator({
      storageFactory,
      tabRestoreHandler: {
        openTab: async (url) => { openedTabs.push(url); return `restored-${openedTabs.length}`; },
      },
    });
    const store = await sessionCoordinator.initializeForProfile(profileContext1);
    await store.saveSnapshot([{
      id: 'window-owner-race',
      tabs: [
        { id: 'race-1', url: 'https://one.example', title: 'One' },
        { id: 'race-2', url: 'https://two.example', title: 'Two' },
        { id: 'race-3', url: 'https://three.example', title: 'Three' },
      ],
      activeTabIndex: 0,
    }]);

    const result = await sessionCoordinator.restoreSession(profileContext1, () => openedTabs.length === 0);

    expect(openedTabs).toEqual(['https://one.example/']);
    expect(result).toMatchObject({ success: false, restoredCount: 1, error: 'UNAUTHORIZED_CONTEXT' });
    sessionCoordinator.close();
  });

  it('5.3: Detects crash recovery and allows user to restore or discard cleanly', async () => {
    const sessionCoordinator = new SessionCoordinator({ storageFactory });
    await sessionCoordinator.initializeForProfile(profileContext1);

    const store = await sessionCoordinator.getStoreForProfile(profileContext1.id);
    await store.saveSnapshot([
      {
        id: 'win-crash',
        tabs: [{ id: 't1', url: 'https://unclosed-work.com', title: 'Work' }],
        activeTabIndex: 0,
      },
    ]);

    // Check recoverable snapshot
    const recoverable = await sessionCoordinator.getRecoverableCrashSession(profileContext1.id);
    expect(recoverable).not.toBeNull();
    expect(recoverable?.windows[0].tabs[0].url).toBe('https://unclosed-work.com/');

    // Discard crash session
    await sessionCoordinator.discardCrashSession(profileContext1.id);
    const recoverableAfterDiscard = await sessionCoordinator.getRecoverableCrashSession(profileContext1.id);
    expect(recoverableAfterDiscard).toBeNull();

    sessionCoordinator.close();
  });
});

import type { WindowInput } from '../session/session_serializer';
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

  it('keeps the entire committed session on disk during a partial replay, then resumes autosave', async () => {
    const windows = ['one', 'two'].map(id => ({ id, activeTabIndex: 0,
      tabs: [{ id, url: `https://${id}.test/`, title: id }] }));
    let current = true;
    const coordinator = new SessionCoordinator({ storageFactory, tabRestoreHandler: {
      openTab: async () => {
        coordinator.notifyTabsChanged(profileContext1, [windows[0]]);
        await coordinator.flushPendingSaves();
        await coordinator.handleCleanShutdown(profileContext1, [windows[0]]);
        current = false;
        return 'one';
      },
    } });
    const store = await coordinator.initializeForProfile(profileContext1);
    await store.saveSnapshot(windows, true);
    expect((await coordinator.restoreSession(profileContext1, () => current)).restoredCount).toBe(1);
    await coordinator.close();
    const retry = new SessionCoordinator({ storageFactory, tabRestoreHandler: { openTab: url => url } });
    const recovered = await retry.initializeForProfile(profileContext1);
    expect(recovered.wasUncleanShutdown()).toBe(true);
    expect(recovered.getRecoverableSnapshot()?.windows.map(win => win.id)).toEqual(['one', 'two']);
    expect(await retry.restoreSession(profileContext1)).toMatchObject({ success: true, restoredCount: 2 });
    retry.notifyTabsChanged(profileContext1, [windows[1]]);
    await retry.flushPendingSaves();
    expect((await recovered.getLatestSnapshot())?.windows.map(win => win.id)).toEqual(['two']);
    await retry.close();
  });

  it('replays complete per-window snapshots across edited and immediate restarts', async () => {
    const tab = (id: string) => ({ id, url: 'https://same.test/', title: id });
    const group = { id: 'group-a', name: 'A', color: 'blue', collapsed: true, orderedMemberIds: ['grouped'] };
    const seed: WindowInput[] = [
      { id: 'a', activeTabIndex: 2, groups: [group], tabs: [
        { ...tab('pinned'), pinned: true }, { ...tab('grouped'), groupId: group.id, muted: true }, tab('move'),
      ] },
      { id: 'b', activeTabIndex: 1, tabs: [tab('remove'), tab('keep')] },
      { id: 'c', activeTabIndex: 1, tabs: ['new1', 'new2'].map(id => ({ id, url: 'oyvyo://newtab', title: 'Nova aba' })) },
    ];
    const boot = (live: Map<string, WindowInput>) => {
      const window = (id: string) => {
        if (!live.has(id)) live.set(id, { id, tabs: [], activeTabIndex: 0, groups: [] });
        return live.get(id)!;
      };
      return new SessionCoordinator({ storageFactory, tabRestoreHandler: {
        restoreGroup: (group, _context, id) => { window(id).groups!.push(group); return true; },
        openTab: (url, _context, active, options) => {
          const win = window(options!.windowId!);
          if (active) win.activeTabIndex = win.tabs.length;
          win.tabs.push({ id: options!.id!, url, title: options!.title!, pinned: options!.pinned,
            muted: options!.muted, groupId: options!.groupId });
          return options!.id!;
        },
      } });
    };
    const shape = (windows: WindowInput[]) => windows.map(win => ({
      id: win.id, active: win.tabs[win.activeTabIndex]?.id, groups: win.groups ?? [],
      tabs: win.tabs.map(tab => [tab.id, tab.url, !!tab.pinned, !!tab.muted, tab.groupId]),
    }));
    const first = boot(new Map());
    const other = { ...profileContext1, id: 'profile-other', partition: 'persist:other' };
    await first.handleCleanShutdown(other, [{ id: 'other', activeTabIndex: 0, tabs: [tab('other')] }]);
    await first.handleCleanShutdown(profileContext1, [...seed, { id: 'private', partition: 'private:hidden',
      activeTabIndex: 0, tabs: [tab('private')] }]);
    await first.close();
    let expected = shape(seed);
    for (let cycle = 0; cycle < 3; cycle++) {
      const live = new Map<string, WindowInput>();
      const coordinator = boot(live);
      expect((await coordinator.restoreSession(profileContext1)).success).toBe(true);
      expect(shape([...live.values()])).toEqual(expected);
      if (cycle === 0) {
        const a = live.get('a')!;
        const b = live.get('b')!;
        b.tabs.push(a.tabs.pop()!);
        b.tabs.shift();
        a.activeTabIndex = 1;
        b.activeTabIndex = 1;
        expected = shape([...live.values()]);
      }
      await coordinator.handleCleanShutdown(profileContext1, [...live.values()]);
      await coordinator.close();
    }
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
    expect(snap?.windows[0].tabs.map(tab => tab.url)).toEqual(['https://valid-one.com/', 'oyvyo://newtab', 'https://valid-two.com/']);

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

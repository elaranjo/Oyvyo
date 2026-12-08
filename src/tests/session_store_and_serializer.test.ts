import { isEligibleForHistory } from '../history/url_sanitizer';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { ProfileStoreWriteOutcomeUnknownError } from '../profiles/profile_store_outcome';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext } from '../profiles/schemas';
import { SessionStore, registerSessionStoreManifests } from '../session/session_store';
import { serializeWindowSnapshots } from '../session/session_serializer';
import { SessionCoordinator } from '../session/session_coordinator';
import { migrateSessionSnapshot, SESSION_STORE_KIND } from '../session/types';

describe('Session Serialization and Atomic Snapshots (Group 4)', () => {
  let tmpDir: string;
  let storageFactory: ProfileStorageFactory;

  const profileContext1 = createProfileContext(
    {
      id: 'profile-sess-1',
      name: 'Session User',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:sess1',
    true
  );

  beforeEach(() => {
    storeManifestRegistry.unlockForTesting();
    registerSessionStoreManifests();

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sess-test-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
  });

  afterEach(() => {
    storageFactory.closeAllHandlesForProfile(profileContext1.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  it('restores the attachment conversation of a new tab after reopening the session store', async () => {
    const profile = { ...profileContext1, partition: 'persist:profile-' + profileContext1.id };
    const conversation = '0c5dc58d-df6d-448d-a2f7-a2b435dbc733';
    const tab = { id: 'tab-file', url: 'oyvyo://newtab', title: 'Nova aba', attachmentConversationId: conversation };
    const windows = serializeWindowSnapshots([{ id: 'owner', partition: profile.partition, tabs: [tab], activeTabIndex: 0 }]);
    const store = new SessionStore({ storageFactory, profileContext: profile });
    await store.initialize();
    await store.saveSnapshot(windows, true);
    store.close();
    const reopened = new SessionStore({ storageFactory, profileContext: profile });
    try {
      await reopened.initialize();
      expect((await reopened.getLatestSnapshot())?.windows[0]?.tabs[0]).toMatchObject(tab);
    } finally {
      reopened.close();
    }
  });

  it('does not write raw session persistence errors to the console', async () => {
    const secret = 'PRIVATE_SESSION_ERROR_7166';
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = new SessionStore({ storageFactory, profileContext: profileContext1,
      persistence: { read: async () => { throw new Error(secret); }, write: async () => { throw new Error(secret); } } });
    try {
      await store.initialize();
      await store.saveSnapshot([{ id: 'window-test', tabs: [], activeTabIndex: 0 }]);
      expect(warning).toHaveBeenCalled();
      expect(JSON.stringify(warning.mock.calls)).not.toContain(secret);
    } finally {
      store.close(); warning.mockRestore();
    }
  });

  it('4.1: Serializes windows and tabs while sanitizing credentials and excluding private partitions', () => {
    const rawWindows = [
      {
        id: 'win-1',
        activeTabIndex: 0,
        tabs: [
          {
            id: 'tab-1',
            url: 'https://user:password@example.com/dashboard?token=secret123&page=home',
            title: 'Dashboard',
            partition: 'persist:sess1',
          },
          {
            id: 'tab-2',
            url: 'https://private-mode.com/incognito',
            title: 'Private Tab',
            partition: 'private-window-1',
          },
          {
            id: 'tab-3',
            url: 'about:blank',
            title: 'Blank',
            partition: 'persist:sess1',
          },
        ],
      },
    ];

    const serialized = serializeWindowSnapshots(rawWindows);
    expect(serialized.length).toBe(1);
    expect(serialized[0].tabs.map(tab => tab.id)).toEqual(['tab-1', 'tab-3']);
    expect(serialized[0].tabs[1].url).toBe('oyvyo://newtab');
    expect(serialized[0].tabs[0].url).toBe('https://example.com/dashboard?page=home');
    expect(serialized[0].tabs[0].title).toBe('Dashboard');
    expect(serialized[0].activeTabIndex).toBe(0);
  });

  it('round-trips repeated new tabs, selected fallback and sanitized web URLs without changing history eligibility', async () => {
    const urls = ['oyvyo://newtab', 'oyvyo://newtab/', 'https://user:SECRET@web.test/?token=SECRET', 'blob:SECRET'];
    const windows = serializeWindowSnapshots([{ id: 'saved', activeTabIndex: 3,
      tabs: urls.map((url, index) => ({ id: String(index), url, title: index === 3 ? 'SECRET' : 'Page',
        favicon: index === 3 ? 'data:SECRET' : undefined })),
    }, { id: 'private', partition: 'private:hidden', activeTabIndex: 0,
      tabs: [{ id: 'private', url: 'https://SECRET/', title: 'SECRET' }] }]);
    const store = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await store.initialize();
    await store.saveSnapshot(windows, true);
    store.close();
    const reopened = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await reopened.initialize();
    const saved = await reopened.getLatestSnapshot();
    expect(saved?.windows).toHaveLength(1);
    expect(saved?.windows[0].activeTabIndex).toBe(3);
    expect(saved?.windows[0].tabs.map(tab => tab.url)).toEqual([
      'oyvyo://newtab', 'oyvyo://newtab', 'https://web.test/', 'oyvyo://newtab',
    ]);
    expect(JSON.stringify(saved)).not.toContain('SECRET');
    expect(isEligibleForHistory('oyvyo://newtab', profileContext1.partition)).toBe(false);
    reopened.close();
  });

  it('4.2: Debounces atomic snapshots upon rapid event bursts', async () => {
    const coordinator = new SessionCoordinator({ storageFactory, debounceMs: 50 });
    await coordinator.initializeForProfile(profileContext1);

    let providerCallCount = 0;
    coordinator.registerWindowProvider(async () => {
      providerCallCount++;
      return [
        {
          id: 'win-burst',
          tabs: [{ id: 't1', url: 'https://burst.com', title: 'Burst' }],
          activeTabIndex: 0,
        },
      ];
    });

    // Fire 5 dirty events in quick succession
    coordinator.notifySessionChanged(profileContext1.id);
    coordinator.notifySessionChanged(profileContext1.id);
    coordinator.notifySessionChanged(profileContext1.id);
    coordinator.notifySessionChanged(profileContext1.id);
    coordinator.notifySessionChanged(profileContext1.id);

    // Wait for debounce timer
    await new Promise((r) => setTimeout(r, 120));

    expect(providerCallCount).toBe(1);

    const store = await coordinator.getStoreForProfile(profileContext1.id);
    const snap = await store.getLatestSnapshot();
    expect(snap?.windows[0].tabs[0].url).toBe('https://burst.com/');

    coordinator.close();
  });

  it('commits the final pre-close session after an in-flight autosave', async () => {
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const writing = new Promise<void>(resolve => { started = resolve; });
    const coordinator = new SessionCoordinator({ storageFactory, persistence: {
      read: async () => null, write: async () => { started(); await gate; },
    } });
    const window = (id: string) => ({ id, activeTabIndex: 0, tabs: [{ id, title: id, url: 'https://example.com' }] });
    coordinator.notifyTabsChanged(profileContext1, [window('old')]);
    const flush = coordinator.flushPendingSaves();
    await writing;
    coordinator.notifyTabsChanged(profileContext1, [window('draining')]);
    const final = coordinator.handleCleanShutdown(profileContext1, [window('before-close')]);
    release();
    await Promise.all([flush, final]);
    await coordinator.close();
    const reopened = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await reopened.initialize();
    expect(await reopened.getLatestSnapshot()).toMatchObject({ revision: 2, cleanExit: true, windows: [{ id: 'before-close' }] });
    reopened.close();
  });

  it('orders close/reopen, retries creation, and reconciles a failed consumption without a duplicate', async () => {
    const open = vi.fn(async (_url: string): Promise<string | null> => 'created');
    const coordinator = new SessionCoordinator({ storageFactory, tabRestoreHandler: { openTab: open } });
    const record = (title: string) => coordinator.recordClosedTab(profileContext1, { title, url: `https://${title}.test/`, windowId: 'w' });
    const reopen = () => coordinator.openRecentlyClosedTab(profileContext1, 'w');
    await record('a');
    const closing = record('b');
    const [b, a] = await Promise.all([reopen(), reopen()]);
    await closing;
    expect([b?.record.title, a?.record.title]).toEqual(['b', 'a']);
    expect(open).toHaveBeenCalledTimes(2);
    expect(await reopen()).toBeNull();
    await record('c');
    open.mockResolvedValueOnce(null);
    expect(await reopen()).toBeNull();
    const store = await coordinator.getStoreForProfile(profileContext1);
    const write = vi.spyOn(store as any, 'writeStore').mockRejectedValueOnce(new Error('disk error'));
    await expect(reopen()).rejects.toThrow('disk error');
    expect(store.getRecentlyClosedTabs()).toHaveLength(1);
    expect((await reopen())?.record.title).toBe('c');
    expect(open).toHaveBeenCalledTimes(4);
    expect(store.getRecentlyClosedTabs()).toEqual([]);
    write.mockRestore();
    await coordinator.close();
  });

  it('reopens only the restored secondary window entries and keeps profile-level reopen available', async () => {
    const first = new SessionCoordinator({ storageFactory });
    const primary = { title: 'primary', url: 'https://one.test/', windowId: 'durable-one' };
    const secondary = { title: 'secondary', url: 'https://two.test/', windowId: 'durable-two' };
    await first.recordClosedTab(profileContext1, secondary);
    await first.recordClosedTab(profileContext1, primary);
    await first.close();
    const openTab = vi.fn(async () => 'created');
    const second = new SessionCoordinator({ storageFactory, tabRestoreHandler: { openTab } });
    expect((await second.openRecentlyClosedTab(profileContext1, secondary.windowId))?.record.url).toBe(secondary.url);
    expect(await second.openRecentlyClosedTab(profileContext1, secondary.windowId)).toBeNull();
    expect((await second.reopenClosedTab(profileContext1))?.url).toBe(primary.url);
    expect(openTab).toHaveBeenCalledTimes(2);
    await second.close();
  });

  it('4.3: Manages clean shutdown markers vs unclean crash detection', async () => {
    const store = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await store.initialize();

    await store.saveSnapshot([
      {
        id: 'win-1',
        tabs: [{ id: 't1', url: 'https://crash-test.com', title: 'Crash' }],
        activeTabIndex: 0,
      },
    ]);

    // When no clean shutdown marker is written, isCrashRecoverable should be true
    const isCrash = await store.isCrashRecoverable();
    expect(isCrash).toBe(true);

    // Write clean shutdown marker
    await store.writeCleanShutdownMarker();
    const isCrashAfterClean = await store.isCrashRecoverable();
    expect(isCrashAfterClean).toBe(false);

    // Discarding crash cleans up snapshot if requested
    await store.discardCrashSnapshot();
    const afterDiscard = await store.getLatestSnapshot();
    expect(afterDiscard?.windows.length).toBe(0);

    store.close();
  });

  it('prefers Rust SQLite snapshots, imports the legacy profile store once, and preserves profile scope', async () => {
    const legacy = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await legacy.initialize();
    await legacy.saveSnapshot([{ id: 'win-legacy', tabs: [{ id: 'tab-legacy', url: 'https://legacy.example', title: 'Legacy' }], activeTabIndex: 0 }]);
    legacy.close();

    const records = new Map<string, { schemaVersion: number; data: unknown }>();
    const persistence = {
      read: async (profileId: string, kind: 'session' | 'recently_closed') => records.get(`${profileId}:${kind}`) ?? null,
      write: async (profileId: string, kind: 'session' | 'recently_closed', schemaVersion: number, data: unknown) => {
        records.set(`${profileId}:${kind}`, { schemaVersion, data });
      },
    };
    const migrated = new SessionStore({ storageFactory, profileContext: profileContext1, persistence });
    await migrated.initialize();
    expect(records.get(`${profileContext1.id}:session`)?.data).toMatchObject({ windows: [{ id: 'win-legacy' }] });
    expect(fs.readdirSync(storageFactory.getProfileDirectory(profileContext1.id))
      .some((filename) => filename.startsWith('browser-session.json.pre-sqlite-') && filename.endsWith('.bak'))).toBe(true);
    expect((await migrated.getLatestSnapshot())?.windows[0].id).toBe('win-legacy');

    await migrated.saveSnapshot([{ id: 'win-rust', tabs: [{ id: 'tab-rust', url: 'https://rust.example', title: 'Rust' }], activeTabIndex: 0 }]);
    migrated.close();

    const reopened = new SessionStore({ storageFactory, profileContext: profileContext1, persistence });
    await reopened.initialize();
    expect((await reopened.getLatestSnapshot())?.windows[0].id).toBe('win-rust');
    expect(records.has('another-profile:session')).toBe(false);
    reopened.close();
  });

  it('does not rewrite SQLite when the session and fallback are identical', async () => {
    const seed = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await seed.initialize();
    await seed.saveSnapshot([{ id: 'win-same', tabs: [{ id: 'tab-same', url: 'https://example.com/', title: 'Same' }], activeTabIndex: 0 }]);
    const snapshot = await seed.getLatestSnapshot();
    seed.close();
    let writes = 0;
    const persistence = { read: async (_profileId: string, kind: 'session' | 'recently_closed') => kind === 'session' ? { schemaVersion: 2, data: snapshot } : null,
      write: async () => { writes++; } };
    const reopened = new SessionStore({ storageFactory, profileContext: profileContext1, persistence });
    await reopened.initialize();
    expect((await reopened.getLatestSnapshot())?.windows[0].id).toBe('win-same');
    expect(writes).toBe(0);
    reopened.close();
  });

  it('migrates a legacy multi-window copy and recovers it across two restarts after primary corruption', async () => {
    const legacyData = {
      schemaVersion: 1,
      profileId: profileContext1.id,
      timestamp: Date.now(),
      cleanExit: false,
      windows: [
        {
          id: 'legacy-window-a',
          activeTabIndex: 1,
          tabs: [
            { id: 'legacy-a1', url: 'https://one.example', title: 'One' },
            { id: 'legacy-a2', url: 'https://two.example', title: 'Two' },
          ],
        },
        {
          id: 'legacy-window-b',
          activeTabIndex: 0,
          tabs: [{ id: 'legacy-b1', url: 'https://three.example', title: 'Three' }],
        },
      ],
    };
    const primaryPath = storageFactory.getStoreFilePath(profileContext1.id, 'browser-session');
    fs.mkdirSync(path.dirname(primaryPath), { recursive: true });
    fs.writeFileSync(primaryPath, JSON.stringify({
      schemaVersion: 1,
      kind: 'browser-session',
      profileId: profileContext1.id,
      updatedAt: new Date().toISOString(),
      data: legacyData,
    }));

    const firstRestart = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await firstRestart.initialize();
    const migrated = await firstRestart.getLatestSnapshot();
    expect(migrated?.windows.map((window) => [window.id, window.tabs.length, window.activeTabIndex])).toEqual([
      ['legacy-window-a', 2, 1],
      ['legacy-window-b', 1, 0],
    ]);
    await firstRestart.close();
    expect(fs.existsSync(`${primaryPath}.bak`)).toBe(true);
    expect(JSON.parse(fs.readFileSync(`${primaryPath}.bak`, 'utf8')).data.schemaVersion).toBe(1);

    fs.writeFileSync(primaryPath, '{corrupt primary');
    const secondRestart = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await secondRestart.initialize();
    const recovered = await secondRestart.getLatestSnapshot();
    expect(recovered?.windows.map((window) => [window.id, window.tabs.map((tab) => tab.id), window.activeTabIndex])).toEqual([
      ['legacy-window-a', ['legacy-a1', 'legacy-a2'], 1],
      ['legacy-window-b', ['legacy-b1'], 0],
    ]);
    expect(recovered?.revision).toBe(migrated?.revision);
    await secondRestart.close();

    const thirdRestart = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await thirdRestart.initialize();
    const stable = await thirdRestart.getLatestSnapshot();
    expect(stable?.windows.map((window) => [window.id, window.tabs.length, window.activeTabIndex])).toEqual([
      ['legacy-window-a', 2, 1],
      ['legacy-window-b', 1, 0],
    ]);
    await thirdRestart.close();
  });

  it('recovers a newer JSON session snapshot when SQLite is stale', async () => {
    const legacy = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await legacy.initialize();
    await legacy.saveSnapshot([{ id: 'win-latest', tabs: [{ id: 'tab-latest', url: 'https://latest.example', title: 'Latest' }], activeTabIndex: 0 }]);
    await legacy.saveSnapshot([{ id: 'win-latest', tabs: [{ id: 'tab-latest', url: 'https://latest.example', title: 'Latest' }], activeTabIndex: 0 }]);
    const latest = await legacy.getLatestSnapshot();
    expect(latest).not.toBeNull();
    await legacy.close();

    const latestWithoutChecksum = { ...latest! };
    delete latestWithoutChecksum.checksum;
    const records = new Map<string, { schemaVersion: number; data: any }>([[`${profileContext1.id}:session`, {
      schemaVersion: 2,
      data: { ...latestWithoutChecksum, revision: latest!.revision! - 1, timestamp: latest!.timestamp - 1, windows: [] },
    }]]);
    const persistence = {
      read: async (profileId: string, kind: 'session' | 'recently_closed') => records.get(`${profileId}:${kind}`) ?? null,
      write: async (profileId: string, kind: 'session' | 'recently_closed', schemaVersion: number, data: unknown) => {
        records.set(`${profileId}:${kind}`, { schemaVersion, data });
      },
    };
    const recovered = new SessionStore({ storageFactory, profileContext: profileContext1, persistence });
    await recovered.initialize();
    expect((await recovered.getLatestSnapshot())?.windows[0].id).toBe('win-latest');
    expect(records.get(`${profileContext1.id}:session`)?.data.windows[0].tabs[0].url).toBe('https://latest.example/');
    await recovered.close();
  });

  it('versions and checksums snapshots and rejects content changed after commit', async () => {
    const store = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await store.initialize();
    const windows = [{ id: 'win-checksum', tabs: [{ id: 'tab-checksum', url: 'https://checksum.example', title: 'Committed' }], activeTabIndex: 0 }];
    await store.saveSnapshot(windows);
    const first = await store.getLatestSnapshot();
    await store.saveSnapshot(windows);
    const second = await store.getLatestSnapshot();
    expect(first?.revision).toBe(1);
    expect(second?.revision).toBe(2);
    expect(second?.checksum).toMatch(/^[a-f0-9]{64}$/);
    const tampered = { ...second!, windows: [{ ...second!.windows[0], tabs: [] }] };
    expect(() => migrateSessionSnapshot(tampered)).toThrow(/checksum/i);
    await store.close();
  });

  it('fails visibly when primary and fallback have conflicting contents at the same revision', async () => {
    const legacy = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await legacy.initialize();
    await legacy.saveSnapshot([{ id: 'win-source', tabs: [{ id: 'tab-source', url: 'https://source.example', title: 'Source' }], activeTabIndex: 0 }]);
    const source = await legacy.getLatestSnapshot();
    await legacy.close();
    const conflict = migrateSessionSnapshot({
      ...source!,
      checksum: undefined,
      windows: [{ id: 'win-conflict', tabs: [{ id: 'tab-conflict', url: 'https://conflict.example', title: 'Conflict' }], activeTabIndex: 0 }],
    });
    const persistence = {
      read: async (_profileId: string, kind: 'session' | 'recently_closed') => kind === 'session'
        ? { schemaVersion: 2, data: conflict }
        : null,
      write: async () => undefined,
    };
    const recovered = new SessionStore({ storageFactory, profileContext: profileContext1, persistence });
    await expect(recovered.initialize()).rejects.toThrow('SESSION_SNAPSHOT_CONFLICT');
    recovered.close();
  });

  it('keeps a session recoverable when the primary snapshot write fails', async () => {
    const records = new Map<string, { schemaVersion: number; data: unknown }>();
    let failNextWrite = false;
    const persistence = {
      read: async (profileId: string, kind: 'session' | 'recently_closed') => records.get(`${profileId}:${kind}`) ?? null,
      write: async (profileId: string, kind: 'session' | 'recently_closed', schemaVersion: number, data: unknown) => {
        if (failNextWrite) {
          failNextWrite = false;
          throw new Error('injected primary write failure');
        }
        records.set(`${profileId}:${kind}`, { schemaVersion, data });
      },
    };
    const firstRun = new SessionStore({ storageFactory, profileContext: profileContext1, persistence });
    await firstRun.initialize();
    failNextWrite = true;
    await firstRun.saveSnapshot([{ id: 'win-fallback', tabs: [{ id: 'tab-fallback', url: 'https://fallback.example', title: 'Fallback' }], activeTabIndex: 0 }]);
    await firstRun.close();

    const nextRun = new SessionStore({ storageFactory, profileContext: profileContext1, persistence });
    await nextRun.initialize();
    expect((await nextRun.getLatestSnapshot())?.windows[0].id).toBe('win-fallback');
    expect(records.get(`${profileContext1.id}:session`)).toMatchObject({ data: { windows: [{ id: 'win-fallback' }] } });
    await nextRun.close();
  });

  it('does not retry or write a fallback when the primary write outcome is unknown', async () => {
    let writes = 0;
    const persistence = { read: async () => null, write: async () => { writes++; throw new ProfileStoreWriteOutcomeUnknownError(); } };
    const store = new SessionStore({ storageFactory, profileContext: profileContext1, persistence });
    await store.initialize();
    const fallback = storageFactory.getStoreFilePath(profileContext1.id, SESSION_STORE_KIND);
    const before = fs.existsSync(fallback) ? fs.readFileSync(fallback, 'utf8') : null;
    const windows = [{ id: 'win-unknown', tabs: [{ id: 'tab-unknown', url: 'https://example.com/', title: 'Example' }], activeTabIndex: 0 }];
    await expect(store.saveSnapshot(windows)).rejects.toMatchObject({ name: 'ProfileStoreWriteOutcomeUnknownError' });
    await expect(store.saveSnapshot(windows)).rejects.toThrow('reconciliation is required');
    expect(writes).toBe(1);
    expect(fs.existsSync(fallback) ? fs.readFileSync(fallback, 'utf8') : null).toBe(before);
    await store.close();
  });

  it('ignores an interrupted temporary snapshot and recovers the last committed revision', async () => {
    const firstRun = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await firstRun.initialize();
    await firstRun.saveSnapshot([{ id: 'win-committed', tabs: [{ id: 'tab-committed', url: 'https://committed.example', title: 'Committed' }], activeTabIndex: 0 }]);
    const committed = await firstRun.getLatestSnapshot();
    await firstRun.close();

    const primaryPath = storageFactory.getStoreFilePath(profileContext1.id, 'browser-session');
    fs.writeFileSync(`${primaryPath}.interrupted.tmp`, '{"schemaVersion":2,"data":', 'utf8');

    const afterCrash = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await afterCrash.initialize();
    const recovered = await afterCrash.getLatestSnapshot();
    expect(recovered?.revision).toBe(committed?.revision);
    expect(recovered?.checksum).toBe(committed?.checksum);
    expect(recovered?.windows[0].tabs[0].url).toBe('https://committed.example/');
    await afterCrash.close();
  });

  it('4.4: Manages recently-closed tabs with FIFO eviction at max capacity and exclusions', async () => {
    const store = new SessionStore({ storageFactory, profileContext: profileContext1, maxClosedTabs: 3 });
    await store.initialize();

    // 1. Excluded schemes / partitions
    await store.recordClosedTab({ url: 'about:blank', title: 'Blank' });
    await store.recordClosedTab({ url: 'https://secret.com', title: 'Secret', partition: 'private-1' });

    let list = store.getRecentlyClosed();
    expect(list.length).toBe(0);

    // 2. Add valid tabs up to capacity + overflow
    await store.recordClosedTab({ url: 'https://tab1.com', title: 'Tab 1' });
    await store.recordClosedTab({ url: 'https://tab2.com', title: 'Tab 2' });
    await store.recordClosedTab({ url: 'https://tab3.com', title: 'Tab 3' });
    await store.recordClosedTab({ url: 'https://tab4.com', title: 'Tab 4' }); // triggers eviction of tab1

    list = store.getRecentlyClosed();
    expect(list.length).toBe(3);
    expect(list[0].url).toBe('https://tab4.com/'); // LIFO (most recent first)
    expect(list[2].url).toBe('https://tab2.com/');

    // 3. Reopen closed tab
    const reopened = await store.removeClosedTab(list[0].id);
    expect(reopened?.url).toBe('https://tab4.com/');
    expect(store.getRecentlyClosed().length).toBe(2);

    store.close();
  });

  it('restores a closed window as one LIFO record with its active position', async () => {
    const store = new SessionStore({ storageFactory, profileContext: profileContext1, maxClosedTabs: 2 });
    await store.initialize();
    const closed = await store.recordClosedWindow({
      id: 'win-closed',
      activeTabIndex: 1,
      tabs: [
        { url: 'https://first.example', title: 'First' },
        { url: 'https://active.example', title: 'Active' },
        { url: 'about:blank', title: 'Ignored' },
      ],
    });
    expect(closed?.tabs).toHaveLength(2);
    expect(closed?.activeTabIndex).toBe(1);
    expect((await store.getRecentlyClosedWindows())[0].id).toBe('win-closed');
    expect((await store.popRecentlyClosedWindow())?.tabs[1].url).toBe('https://active.example/');
    store.close();
  });
});

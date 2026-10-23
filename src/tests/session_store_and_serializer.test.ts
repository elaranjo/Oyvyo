import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext } from '../profiles/schemas';
import { SessionStore, registerSessionStoreManifests } from '../session/session_store';
import { serializeWindowSnapshots } from '../session/session_serializer';
import { SessionCoordinator } from '../session/session_coordinator';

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
    expect(serialized[0].tabs.length).toBe(1); // tab-2 (private) and tab-3 (blank) excluded
    expect(serialized[0].tabs[0].url).toBe('https://example.com/dashboard?page=home');
    expect(serialized[0].tabs[0].title).toBe('Dashboard');
    expect(serialized[0].activeTabIndex).toBe(0);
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

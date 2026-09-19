import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext } from '../profiles/schemas';
import { HistoryStore, registerHistoryStoreManifest } from '../history/history_store';
import { SessionStore, registerSessionStoreManifests } from '../session/session_store';
import { HistoryService } from '../history/history_service';
import { SessionCoordinator } from '../session/session_coordinator';

describe('End-to-End Reliability and Privacy Gate (Group 7)', () => {
  let tmpDir: string;
  let storageFactory: ProfileStorageFactory;

  const profileContext1 = createProfileContext(
    {
      id: 'profile-gate-1',
      name: 'Gate User 1',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:gate1',
    true
  );

  const profileContext2 = createProfileContext(
    {
      id: 'profile-gate-2',
      name: 'Gate User 2',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:gate2',
    false
  );

  beforeEach(() => {
    storeManifestRegistry.unlockForTesting();
    registerHistoryStoreManifest();
    registerSessionStoreManifests();

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-session-gate-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
  });

  afterEach(() => {
    storageFactory.closeAllHandlesForProfile(profileContext1.id);
    storageFactory.closeAllHandlesForProfile(profileContext2.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it('7.1: Full history deletion preserves open tabs while optionally clearing recently closed tabs', async () => {
    const histStore = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    const sessStore = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await histStore.initialize();
    await sessStore.initialize();

    // Populate history and closed tabs
    await histStore.recordVisit({ url: 'https://site-to-delete.com', title: 'Delete me' });
    await histStore.flush();

    await sessStore.recordClosedTab({ url: 'https://closed-to-delete.com', title: 'Closed Tab' });

    // Open active snapshot representing active open tabs
    await sessStore.saveSnapshot([
      {
        id: 'win-open',
        tabs: [{ id: 'open-tab-1', url: 'https://open-stays-alive.com', title: 'Active Tab' }],
        activeTabIndex: 0,
      },
    ]);

    // Clear history
    await histStore.clearAll();
    expect(histStore.query().totalCount).toBe(0);

    // Open tabs snapshot remains completely unaffected
    const activeSnapshot = await sessStore.getLatestSnapshot();
    expect(activeSnapshot?.windows[0].tabs[0].url).toBe('https://open-stays-alive.com/');

    // Recently closed can also be cleared if requested
    await sessStore.clearRecentlyClosed();
    expect(sessStore.getRecentlyClosed().length).toBe(0);

    histStore.close();
    sessStore.close();
  });

  it('7.2 & 7.3: Complete end-to-end multi-profile isolation and clean initialization on fresh profile', async () => {
    const hist1 = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    const hist2 = new HistoryStore({ storageFactory, profileContext: profileContext2 });
    const sess1 = new SessionStore({ storageFactory, profileContext: profileContext1 });
    const sess2 = new SessionStore({ storageFactory, profileContext: profileContext2 });

    await hist1.initialize();
    await hist2.initialize();
    await sess1.initialize();
    await sess2.initialize();

    // Profile 1 records
    await hist1.recordVisit({ url: 'https://profile1-only.com', title: 'Profile 1' });
    await sess1.saveSnapshot([
      {
        id: 'p1-win',
        tabs: [{ id: 'p1-tab', url: 'https://p1-open.com', title: 'P1' }],
        activeTabIndex: 0,
      },
    ]);

    // Profile 2 records
    await hist2.recordVisit({ url: 'https://profile2-only.com', title: 'Profile 2' });
    await sess2.saveSnapshot([
      {
        id: 'p2-win',
        tabs: [{ id: 'p2-tab', url: 'https://p2-open.com', title: 'P2' }],
        activeTabIndex: 0,
      },
    ]);

    await hist1.flush();
    await hist2.flush();

    // Verify isolation
    const q1 = hist1.query();
    const q2 = hist2.query();
    expect(q1.totalCount).toBe(1);
    expect(q1.items[0].url).toBe('https://profile1-only.com/');

    expect(q2.totalCount).toBe(1);
    expect(q2.items[0].url).toBe('https://profile2-only.com/');

    const s1 = await sess1.getLatestSnapshot();
    const s2 = await sess2.getLatestSnapshot();
    expect(s1?.windows[0].tabs[0].url).toBe('https://p1-open.com/');
    expect(s2?.windows[0].tabs[0].url).toBe('https://p2-open.com/');

    // Verify fresh third profile starts clean without errors or legacy residue
    const freshContext = createProfileContext(
      {
        id: 'profile-fresh-3',
        name: 'Fresh User',
        status: 'active',
        schemaVersion: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      'persist:fresh3',
      false
    );

    const freshHist = new HistoryStore({ storageFactory, profileContext: freshContext });
    const freshSess = new SessionStore({ storageFactory, profileContext: freshContext });
    await freshHist.initialize();
    await freshSess.initialize();

    expect(freshHist.query().totalCount).toBe(0);
    expect(await freshSess.getLatestSnapshot()).toBeNull();
    expect(await freshSess.isCrashRecoverable()).toBe(false);

    hist1.close();
    hist2.close();
    sess1.close();
    sess2.close();
    freshHist.close();
    freshSess.close();
  });
});

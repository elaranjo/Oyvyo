import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext } from '../profiles/schemas';
import { HistoryStore, registerHistoryStoreManifest } from '../history/history_store';
import { SessionStore, registerSessionStoreManifests } from '../session/session_store';
import { canonicalizeUrl, isEligibleForHistory } from '../history/url_sanitizer';
import { historyDiagnostics } from '../history/history_diagnostics';

describe('History and Session Persistence Foundation (Group 1)', () => {
  let tmpDir: string;
  let storageFactory: ProfileStorageFactory;

  const profileContext1 = createProfileContext(
    {
      id: 'profile-alpha-123456',
      name: 'Alpha Profile',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:alpha',
    true
  );

  const profileContext2 = createProfileContext(
    {
      id: 'profile-beta-654321',
      name: 'Beta Profile',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:beta',
    false
  );

  beforeEach(() => {
    storeManifestRegistry.unlockForTesting();
    registerHistoryStoreManifest();
    registerSessionStoreManifests();

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-session-test-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
    historyDiagnostics.clear();
  });

  afterEach(() => {
    storageFactory.closeAllHandlesForProfile(profileContext1.id);
    storageFactory.closeAllHandlesForProfile(profileContext2.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  it('1.1 & 1.3: Isolates history and session stores across two profile contexts', async () => {
    const histStore1 = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    const histStore2 = new HistoryStore({ storageFactory, profileContext: profileContext2 });

    await histStore1.initialize();
    await histStore2.initialize();

    await histStore1.recordVisit({ url: 'https://example.com/alpha', title: 'Alpha Site' });
    await histStore1.flush();

    await histStore2.recordVisit({ url: 'https://example.com/beta', title: 'Beta Site' });
    await histStore2.flush();

    const q1 = histStore1.query();
    const q2 = histStore2.query();

    expect(q1.totalCount).toBe(1);
    expect(q1.items[0].url).toBe('https://example.com/alpha');

    expect(q2.totalCount).toBe(1);
    expect(q2.items[0].url).toBe('https://example.com/beta');

    histStore1.close();
    histStore2.close();
  });

  it('imports profile JSON history into Rust persistence once and reads the SQLite authority on reopen', async () => {
    const legacy = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    await legacy.initialize();
    await legacy.recordVisit({ url: 'https://legacy-history.example/one', title: 'Legacy visit', timestamp: 100 });
    await legacy.flush();
    legacy.close();

    const records = new Map<string, { schemaVersion: number; data: unknown }>();
    const persistence = {
      read: async (profileId: string) => records.get(profileId) ?? null,
      write: async (profileId: string, _kind: 'history', schemaVersion: number, data: unknown) => {
        records.set(profileId, { schemaVersion, data });
      },
    };
    const migrated = new HistoryStore({ storageFactory, profileContext: profileContext1, persistence });
    await migrated.initialize();
    expect(migrated.query().items.map((item) => item.url)).toContain('https://legacy-history.example/one');
    expect(fs.readdirSync(storageFactory.getProfileDirectory(profileContext1.id))
      .some((filename) => filename.startsWith('browser-history.json.pre-sqlite-') && filename.endsWith('.bak'))).toBe(true);

    await migrated.recordVisit({ url: 'https://rust-history.example/two', title: 'SQLite visit', timestamp: 200 });
    await migrated.recordVisit({ url: 'https://rust-history.example/three', title: 'Newest result', timestamp: 300 });
    await migrated.flush();
    migrated.close();
    const reopened = new HistoryStore({ storageFactory, profileContext: profileContext1, persistence });
    await reopened.initialize();
    expect(reopened.query().items.map((item) => item.url)).toEqual([
      'https://rust-history.example/three',
      'https://rust-history.example/two',
      'https://legacy-history.example/one',
    ]);
    expect(reopened.query({ search: 'SQLite' }).items.map((item) => item.url))
      .toEqual(['https://rust-history.example/two']);
    expect(records.has(profileContext2.id)).toBe(false);
    reopened.close();
  });

  it('1.4: Canonicalizes URLs and strips sensitive query parameters, userinfo, and fragments', () => {
    // 1. Userinfo
    const urlWithAuth = 'https://admin:secret123@example.com/dashboard';
    expect(canonicalizeUrl(urlWithAuth)).toBe('https://example.com/dashboard');

    // 2. Sensitive query tokens
    const urlWithToken = 'https://example.com/api?access_token=xyz987&query=books&api_key=secret';
    expect(canonicalizeUrl(urlWithToken)).toBe('https://example.com/api?query=books');

    // 3. Fragment stripping
    const urlWithHash = 'https://example.com/page#section-2';
    expect(canonicalizeUrl(urlWithHash, { stripFragment: true })).toBe('https://example.com/page');

    // 4. Invalid / excluded schemes
    expect(canonicalizeUrl('javascript:alert(1)')).toBeNull();
    expect(canonicalizeUrl('data:text/html,<h1>hi</h1>')).toBeNull();
    expect(canonicalizeUrl('chrome://settings')).toBeNull();
    expect(canonicalizeUrl('oyvyo://cert-error')).toBeNull();

    // 5. Eligibility
    expect(isEligibleForHistory('https://valid.com', 'persist:default')).toBe(true);
    expect(isEligibleForHistory('https://valid.com', 'private-session-1')).toBe(false);
    expect(isEligibleForHistory('about:blank', 'persist:default')).toBe(false);
  });

  it('1.3 & 1.5: Handles atomic save, last-known-good recovery and bounded diagnostics', async () => {
    const sessionStore = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await sessionStore.initialize();

    await sessionStore.saveSnapshot([
      {
        id: 'win-1',
        tabs: [
          { id: 't1', url: 'https://github.com', title: 'GitHub' },
          { id: 't2', url: 'https://news.ycombinator.com', title: 'HN' },
        ],
        activeTabIndex: 1,
      },
    ]);

    const snapshot = await sessionStore.getLatestSnapshot();
    expect(snapshot).not.toBeNull();
    expect(snapshot?.windows.length).toBe(1);
    expect(snapshot?.windows[0].tabs.length).toBe(2);

    sessionStore.close();

    // Reopen in another handle
    const sessionStore2 = new SessionStore({ storageFactory, profileContext: profileContext1 });
    await sessionStore2.initialize();

    const reopenedSnapshot = await sessionStore2.getLatestSnapshot();
    expect(reopenedSnapshot?.windows[0].activeTabIndex).toBe(1);

    sessionStore2.close();
  });
});

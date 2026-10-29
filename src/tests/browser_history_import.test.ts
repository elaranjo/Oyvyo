import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext } from '../profiles/schemas';
import { HistoryStore, registerHistoryStoreManifest } from '../history/history_store';
import type { ImportedHistoryEntry } from '../browserImporter';

describe('Idempotent Browser Import (Group 6)', () => {
  let tmpDir: string;
  let storageFactory: ProfileStorageFactory;

  const profileContext1 = createProfileContext(
    {
      id: 'profile-import-1',
      name: 'Import User',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:import1',
    true
  );

  beforeEach(() => {
    storeManifestRegistry.unlockForTesting();
    registerHistoryStoreManifest();

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-import-test-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
  });

  afterEach(() => {
    storageFactory.closeAllHandlesForProfile(profileContext1.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  it('6.1 & 6.2: Imports Chromium and Unix timestamp fixtures with deduplication and metrics', async () => {
    const store = new HistoryStore({ storageFactory, profileContext: profileContext1, retentionConfig: { maxDays: 2_000 } });
    await store.initialize();

    // Chromium timestamp for 2024-01-01 00:00:00 UTC = 13348550400000000 microseconds
    const chromiumTime = 13348550400000000;
    // Unix millisecond timestamp
    const unixTime = 1704067200000;

    const importedEntries: ImportedHistoryEntry[] = [
      {
        url: 'https://developer.mozilla.org/en-US/docs/Web',
        title: 'MDN Web Docs',
        visitCount: 5,
        lastVisitTime: chromiumTime,
      },
      {
        url: 'https://github.com/trending',
        title: 'GitHub Trending',
        visitCount: 2,
        lastVisitTime: unixTime,
      },
      {
        url: 'about:blank', // invalid URL -> should be ignored/failed
        title: 'Blank',
        visitCount: 1,
        lastVisitTime: unixTime,
      },
      {
        url: 'javascript:alert(1)', // invalid scheme -> should be ignored/failed
        title: 'JS',
        visitCount: 1,
        lastVisitTime: unixTime,
      },
    ];

    // First batch import
    const summary1 = await store.importBatch(importedEntries);
    expect(summary1.added).toBe(2);
    expect(summary1.merged).toBe(0);
    expect(summary1.ignored).toBe(2);
    expect(summary1.failed).toBe(0);

    // Replaying a completed batch is a no-op, including after its first durable import.
    const summary2 = await store.importBatch(importedEntries);
    expect(summary2.added).toBe(0);
    expect(summary2.merged).toBe(0);
    expect(summary2.ignored).toBe(4);
    expect(summary2.failed).toBe(0);

    // Query store and verify totals
    const queryRes = store.query();
    expect(queryRes.totalCount).toBe(2);

    const mdn = queryRes.items.find((i) => i.url.includes('developer.mozilla.org'));
    expect(mdn).toBeDefined();
    expect(mdn?.visitCount).toBe(5);

    await store.close();
    const reopened = new HistoryStore({ storageFactory, profileContext: profileContext1, retentionConfig: { maxDays: 2_000 } });
    await reopened.initialize();
    expect(await reopened.importBatch(importedEntries)).toMatchObject({ added: 0, merged: 0 });
    expect(reopened.query().totalCount).toBe(2);
    await reopened.close();
  });

  it('6.3: Partial-failure isolation keeps valid entries intact', async () => {
    const store = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    await store.initialize();

    const mixedEntries: ImportedHistoryEntry[] = [
      {
        url: 'https://site-valid-a.com',
        title: 'Valid A',
        visitCount: 1,
        lastVisitTime: Date.now(),
      },
      {
        url: 'not-a-valid-url',
        title: 'Malformed',
        visitCount: 1,
        lastVisitTime: Date.now(),
      },
      {
        url: 'https://site-valid-b.com',
        title: 'Valid B',
        visitCount: 3,
        lastVisitTime: Date.now(),
      },
    ];

    const summary = await store.importBatch(mixedEntries);
    expect(summary.added).toBe(2);
    expect(summary.failed).toBe(1);

    const res = store.query();
    expect(res.totalCount).toBe(2);
    expect(res.items.map((i) => i.url)).toContain('https://site-valid-a.com/');
    expect(res.items.map((i) => i.url)).toContain('https://site-valid-b.com/');

    store.close();
  });
});

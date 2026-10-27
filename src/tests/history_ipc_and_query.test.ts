import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext } from '../profiles/schemas';
import { HistoryStore, registerHistoryStoreManifest } from '../history/history_store';

describe('History Query, Deletion and IPC (Group 3)', () => {
  let tmpDir: string;
  let storageFactory: ProfileStorageFactory;

  const profileContext1 = createProfileContext(
    {
      id: 'profile-ipc-1',
      name: 'IPC User 1',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:user1',
    true
  );

  const profileContext2 = createProfileContext(
    {
      id: 'profile-ipc-2',
      name: 'IPC User 2',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    'persist:user2',
    false
  );

  beforeEach(() => {
    storeManifestRegistry.unlockForTesting();
    registerHistoryStoreManifest();

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-ipc-test-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
  });

  afterEach(() => {
    storageFactory.closeAllHandlesForProfile(profileContext1.id);
    storageFactory.closeAllHandlesForProfile(profileContext2.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  it('3.1: Supports chronological listing, query search and pagination with cross-profile isolation', async () => {
    const store1 = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    const store2 = new HistoryStore({ storageFactory, profileContext: profileContext2 });
    await store1.initialize();
    await store2.initialize();

    // Populate profile 1 with 10 entries
    for (let i = 1; i <= 10; i++) {
      await store1.recordVisit({
        url: `https://example.com/page-${i}`,
        title: `Example Page ${i}`,
        timestamp: 1000 + i * 10,
      });
    }

    // Populate profile 2 with 1 entry
    await store2.recordVisit({
      url: 'https://secret-work.com/confidential',
      title: 'Work Private Project',
      timestamp: 5000,
    });

    await store1.flush();
    await store2.flush();

    // Page 1 (limit 4, newest first)
    const page1 = store1.query({ limit: 4, offset: 0 });
    expect(page1.totalCount).toBe(10);
    expect(page1.items.length).toBe(4);
    expect(page1.items[0].url).toBe('https://example.com/page-10');
    expect(page1.items[3].url).toBe('https://example.com/page-7');
    expect(page1.hasMore).toBe(true);

    // Page 2
    const page2 = store1.query({ limit: 4, offset: 4 });
    expect(page2.items.length).toBe(4);
    expect(page2.items[0].url).toBe('https://example.com/page-6');
    expect(page2.hasMore).toBe(true);

    // Search query
    const searchRes = store1.query({ query: 'page-5' });
    expect(searchRes.totalCount).toBe(1);
    expect(searchRes.items[0].url).toBe('https://example.com/page-5');

    // Isolation check: Profile 1 cannot see Profile 2 data
    const leakCheck = store1.query({ query: 'secret-work' });
    expect(leakCheck.totalCount).toBe(0);

    store1.close();
    store2.close();
  });

  it('3.2: Implements single-item, date-range, and full-clear deletion transactions', async () => {
    const store = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    await store.initialize();

    await store.recordVisit({ url: 'https://site-a.com', timestamp: 1000 });
    await store.recordVisit({ url: 'https://site-b.com', timestamp: 2000 });
    await store.recordVisit({ url: 'https://site-c.com', timestamp: 3000 });
    await store.recordVisit({ url: 'https://site-d.com', timestamp: 4000 });
    await store.flush();

    // 1. Delete single item
    const itemA = store.query({ query: 'site-a.com' }).items[0];
    expect(itemA).toBeDefined();
    const del1 = await store.deleteItem(itemA.id);
    expect(del1).toBe(true);
    expect(store.query().totalCount).toBe(3);

    // 2. Delete range (from 2500 to 3500, covers site-c)
    const delCount = await store.deleteRange(2500, 3500);
    expect(delCount).toBe(1);
    expect(store.query().totalCount).toBe(2);
    expect(store.query().items.map((i) => i.url)).toEqual(['https://site-d.com/', 'https://site-b.com/']);

    // 3. Clear all
    await store.clearAll();
    expect(store.query().totalCount).toBe(0);

    store.close();
  });
});

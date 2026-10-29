import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { createProfileContext } from '../profiles/schemas';
import { HistoryStore, registerHistoryStoreManifest } from '../history/history_store';
import { HistoryService } from '../history/history_service';
import { HISTORY_STORE_KIND } from '../history/types';

describe('Browser History Capture and Retention (Group 2)', () => {
  let tmpDir: string;
  let storageFactory: ProfileStorageFactory;

  const profileContext1 = createProfileContext(
    {
      id: 'profile-user-1',
      name: 'Default User',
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
      id: 'profile-user-2',
      name: 'Work User',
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

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-capture-test-'));
    storageFactory = new ProfileStorageFactory({ baseDir: tmpDir });
  });

  afterEach(() => {
    storageFactory.closeAllHandlesForProfile(profileContext1.id);
    storageFactory.closeAllHandlesForProfile(profileContext2.id);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  it('2.1: Records navigation and updates titles in the owning profile context', async () => {
    const service = new HistoryService({ storageFactory });
    await service.initializeForProfile(profileContext1);

    // Record navigation
    await service.onNavigationCommitted(
      profileContext1,
      'https://example.com/docs',
      'Initial Docs',
      'link',
      200
    );

    // Update title after DOM title change
    await service.onTitleUpdated(
      profileContext1,
      'https://example.com/docs',
      'Updated Docs Title'
    );

    const store = await service.getStoreForProfile(profileContext1.id);
    expect(store).toBeDefined();
    await store?.flush();

    const results = store?.query();
    expect(results?.totalCount).toBe(1);
    expect(results?.items[0].url).toBe('https://example.com/docs');
    expect(results?.items[0].title).toBe('Updated Docs Title');
    expect(results?.items[0].visitCount).toBe(1);

    service.close();
  });

  it('shares one in-flight history store initialization across a navigation and query', async () => {
    const persisted = new Map<string, { schemaVersion: number; data: unknown }>();
    let readCount = 0;
    const service = new HistoryService({
      storageFactory,
      persistence: {
        read: async (profileId) => {
          readCount += 1;
          await new Promise((resolve) => setTimeout(resolve, 10));
          return persisted.get(profileId) ?? null;
        },
        write: async (profileId, _kind, schemaVersion, data) => {
          persisted.set(profileId, { schemaVersion, data });
        },
      },
    });

    const [visit] = await Promise.all([
      service.handleNavigation({
        context: profileContext1,
        url: 'http://127.0.0.1:4173/history-init-race',
        isMainFrame: true,
      }),
      service.queryHistory(profileContext1, { limit: 10 }),
    ]);

    const result = await service.queryHistory(profileContext1, { limit: 10 });
    expect(readCount).toBe(1);
    expect(visit?.url).toBe('http://127.0.0.1:4173/history-init-race');
    expect(result.items.map((item) => item.url)).toContain('http://127.0.0.1:4173/history-init-race');
    service.close();
  });

  it('2.2: Aggregates visits for repeated URLs with transition and visit count increment', async () => {
    const store = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    await store.initialize();

    await store.recordVisit({
      url: 'https://news.ycombinator.com',
      title: 'Hacker News',
      transition: 'typed',
      timestamp: 100000,
    });

    await store.recordVisit({
      url: 'https://news.ycombinator.com',
      title: 'Hacker News - Front',
      transition: 'reload',
      timestamp: 200000,
    });

    await store.flush();

    const queryRes = store.query();
    expect(queryRes.totalCount).toBe(1);
    expect(queryRes.items[0].visitCount).toBe(2);
    expect(queryRes.items[0].title).toBe('Hacker News - Front');
    expect(queryRes.items[0].lastVisitTime).toBe(200000);
    expect(queryRes.items[0].firstVisitTime).toBe(100000);

    store.close();
  });

  it('2.3: Excludes internal schemes, error pages, and private partition contexts', async () => {
    const service = new HistoryService({ storageFactory });
    await service.initializeForProfile(profileContext1);

    // 1. Excluded schemes
    await service.onNavigationCommitted(profileContext1, 'about:blank', 'Blank');
    await service.onNavigationCommitted(profileContext1, 'chrome://settings', 'Settings');
    await service.onNavigationCommitted(profileContext1, 'oyvyo://certificate-error', 'Cert Error');
    await service.onNavigationCommitted(profileContext1, 'javascript:void(0)', 'JS');

    // 2. HTTP error codes
    await service.onNavigationCommitted(profileContext1, 'https://example.com/not-found', 'Not Found', 'link', 404);
    await service.onNavigationCommitted(profileContext1, 'https://example.com/server-error', '500', 'link', 500);

    // 3. Private context
    const privateCtx = createProfileContext(
      {
        id: profileContext1.id,
        name: profileContext1.name,
        status: 'active',
        schemaVersion: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      'private-tab-123',
      true
    );
    await service.onNavigationCommitted(privateCtx, 'https://secret.com', 'Secret');

    const store = await service.getStoreForProfile(profileContext1.id);
    await store?.flush();

    const queryRes = store?.query();
    expect(queryRes?.totalCount).toBe(0);

    service.close();
  });

  it('never creates a durable history index for a private partition', async () => {
    const privateContext = createProfileContext({
      id: 'profile-private-history-index',
      name: 'Private history fixture',
      status: 'active',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }, 'private:history-index-fixture', true);
    const store = new HistoryStore({ storageFactory, profileContext: privateContext });
    await store.initialize();
    expect(await store.recordVisit({ url: 'https://private.example/secret' })).toBeNull();
    await store.close();
    const indexPath = path.join(storageFactory.getProfileDirectory(privateContext.id), 'history-index.sqlite3');
    expect(fs.existsSync(indexPath)).toBe(false);
  });

  it('2.4: Prunes out-of-policy records using oldest-first temporal and volume retention', async () => {
    const store = new HistoryStore({
      storageFactory,
      profileContext: profileContext1,
      retentionOptions: {
        maxEntries: 3,
        retentionDays: 30,
      },
    });
    await store.initialize();

    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    // Add 4 entries with different timestamps
    await store.recordVisit({ url: 'https://site1.com', timestamp: now - 40 * dayMs }); // expired (>30 days)
    await store.recordVisit({ url: 'https://site2.com', timestamp: now - 10 * dayMs });
    await store.recordVisit({ url: 'https://site3.com', timestamp: now - 5 * dayMs });
    await store.recordVisit({ url: 'https://site4.com', timestamp: now - 2 * dayMs });
    await store.recordVisit({ url: 'https://site5.com', timestamp: now });

    await store.pruneExpired(now);
    await store.flush();

    const res = store.query();
    // maxEntries is 3, site1 is expired, so only the newest 3 sites remain (site5, site4, site3)
    expect(res.totalCount).toBe(3);
    expect(res.items.map((i) => i.url)).toEqual([
      'https://site5.com/',
      'https://site4.com/',
      'https://site3.com/',
    ]);

    store.close();
  });

  it('supports paginated search and deletion at the configured 10,000 visit limit', async () => {
    const store = new HistoryStore({ storageFactory, profileContext: profileContext1, retentionConfig: { maxDays: 20_000 } });
    await store.initialize();
    const visits = Array.from({ length: 10_000 }, (_, index) => ({
      url: `https://volume-${index}.example/path`,
      title: index === 9_999 ? 'retention sentinel' : `representative page ${index}`,
      lastVisitTime: 1_700_000_000_000 + index,
    }));
    const imported = await store.importBatch(visits);
    expect(imported.added).toBe(10_000);

    const pages = [];
    let cursor: string | undefined;
    const queryStartedAt = Date.now();
    do {
      const page = store.query({ limit: 250, cursor });
      pages.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    const queryElapsedMs = Date.now() - queryStartedAt;
    expect(pages).toHaveLength(10_000);
    expect(queryElapsedMs).toBeLessThan(10_000);
    expect(pages[0].url).toBe('https://volume-9999.example/path');
    expect(store.query({ search: 'retention sentinel' }).items).toHaveLength(1);
    expect(await store.deleteVisit('https://volume-9999.example/path')).toBe(true);
    expect(store.query().totalCount).toBe(9_999);
    await store.close();

    const reopened = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    await reopened.initialize();
    expect(reopened.query({ limit: 10_000 }).totalCount).toBe(9_999);
    await reopened.close();
  });

  it('migrates a legacy history larger than the old limit, keeps a verified rollback copy, and retains new visits', async () => {
    const now = Date.now();
    const visits = Object.fromEntries(Array.from({ length: 10_001 }, (_, index) => {
      const url = `https://legacy-${index}.example/path`;
      const timestamp = now - 10_001 + index;
      return [url, {
        id: `legacy-${index}`, url, title: `Legacy page ${index}`,
        firstVisitTime: timestamp, lastVisitTime: timestamp, visitCount: 1, transition: 'link',
        origin: new URL(url).origin,
      }];
    }));
    const legacyPath = storageFactory.getStoreFilePath(profileContext1.id, HISTORY_STORE_KIND);
    fs.mkdirSync(path.dirname(legacyPath), { recursive: true });
    const legacyBytes = Buffer.from(JSON.stringify({
      schemaVersion: 1, kind: HISTORY_STORE_KIND, profileId: profileContext1.id, updatedAt: new Date(now).toISOString(),
      data: { schemaVersion: 1, profileId: profileContext1.id, visits, lastUpdated: now },
    }));
    fs.writeFileSync(legacyPath, legacyBytes);

    const store = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    await store.initialize();
    expect(store.query({ limit: 10_001 }).totalCount).toBe(10_001);
    const backupPath = `${legacyPath}.pre-sqlite-${(await import('crypto')).createHash('sha256').update(legacyBytes).digest('hex')}.bak`;
    expect(fs.readFileSync(backupPath).equals(legacyBytes)).toBe(true);

    await store.recordVisit({ url: 'https://confirmed-new.example/', timestamp: Date.now() });
    await store.flush();
    expect(store.query({ limit: 10_000 }).items[0].url).toBe('https://confirmed-new.example/');
    expect(store.query({ limit: 10_001 }).totalCount).toBe(10_000);
    await store.close();

    const reopened = new HistoryStore({ storageFactory, profileContext: profileContext1 });
    await reopened.initialize();
    expect(reopened.query({ limit: 10_000 }).items[0].url).toBe('https://confirmed-new.example/');
    expect(reopened.query({ limit: 10_001 }).totalCount).toBe(10_000);
    await reopened.close();
  });
});

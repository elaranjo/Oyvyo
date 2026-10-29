import { afterEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createHash } from 'crypto';
import { HistoryIndexRepository } from '../history/history_index_repository';
import type { HistoryData, HistoryVisitRecord } from '../history/types';

const tempDirs: string[] = [];
function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-history-index-'));
  tempDirs.push(root);
  return root;
}
function visit(url: string, title: string, time: number): HistoryVisitRecord {
  return {
    id: `visit-${time}`, url, title, firstVisitTime: time, lastVisitTime: time,
    visitCount: 1, transition: 'link', origin: new URL(url).origin,
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('HistoryIndexRepository', () => {
  it('resumes a chunked legacy migration after reopening and queries by profile, time, and search', () => {
    const file = path.join(makeRoot(), 'profiles.sqlite3');
    const snapshot: HistoryData = {
      schemaVersion: 1,
      profileId: 'profile-a',
      lastUpdated: 500,
      visits: {
        'https://a.example/': visit('https://a.example/', 'Alpha docs', 100),
        'https://b.example/': visit('https://b.example/', 'Beta docs', 200),
        'https://c.example/': visit('https://c.example/', 'Alpha guide', 300),
        'https://d.example/': visit('https://d.example/', 'Gamma', 400),
      },
    };
    const checksum = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
    const first = new HistoryIndexRepository(file, 'profile-a');
    expect(first.migrateLegacy(snapshot, checksum, 2, 1)).toMatchObject({ imported: 2, resumed: false, complete: false });
    expect(first.loadSnapshot()).toBeNull();
    first.close();

    const resumed = new HistoryIndexRepository(file, 'profile-a');
    expect(resumed.migrateLegacy(snapshot, checksum, 2)).toMatchObject({ imported: 4, resumed: true, complete: true });
    expect(resumed.query({ search: 'alpha', limit: 1 })).toMatchObject({
      totalCount: 2,
      items: [{ url: 'https://c.example/' }],
      nextCursor: '1',
      hasMore: true,
    });
    expect(resumed.query({ startTime: 200, endTime: 300 }).items.map((item) => item.url))
      .toEqual(['https://c.example/', 'https://b.example/']);
    resumed.close();

    const anotherProfile = new HistoryIndexRepository(file, 'profile-b');
    expect(anotherProfile.loadSnapshot()).toBeNull();
    anotherProfile.close();
  });

  it('applies delete and upsert changes transactionally and retains them across restart', () => {
    const file = path.join(makeRoot(), 'profiles.sqlite3');
    const repo = new HistoryIndexRepository(file, 'profile-a');
    const receipt = 'a'.repeat(64);
    const initial: HistoryData = {
      schemaVersion: 1, profileId: 'profile-a', lastUpdated: 100,
      visits: {
        'https://keep.example/': visit('https://keep.example/', 'Keep', 30),
        'https://gone.example/': visit('https://gone.example/', 'Gone', 10),
        'https://range.example/': visit('https://range.example/', 'Range', 20),
      },
      importBatchReceipts: [receipt],
    };
    const checksum = createHash('sha256').update(JSON.stringify(initial)).digest('hex');
    repo.migrateLegacy(initial, checksum);
    repo.apply([
      { kind: 'delete-range', startTime: 10, endTime: 20 },
      { kind: 'upsert', visit: visit('https://new.example/', 'New', 40) },
    ], 200);
    repo.close();

    const reopened = new HistoryIndexRepository(file, 'profile-a');
    expect(reopened.query().items.map((item) => item.url)).toEqual(['https://new.example/', 'https://keep.example/']);
    expect(reopened.hasImportReceipt(receipt)).toBe(true);
    expect(reopened.loadSnapshot()?.importBatchReceipts).toContain(receipt);
    reopened.apply([{ kind: 'clear' }], 300);
    expect(reopened.query().totalCount).toBe(0);
    expect(reopened.hasImportReceipt(receipt)).toBe(false);
    reopened.close();
  });
});

import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import type { HistoryData, HistoryQueryOptions, HistoryQueryResult, HistoryVisitRecord } from './types';

export type HistoryIndexMutation =
  | { kind: 'upsert'; visit: HistoryVisitRecord }
  | { kind: 'import-receipt'; checksum: string }
  | { kind: 'delete'; url: string }
  | { kind: 'delete-range'; startTime: number; endTime: number }
  | { kind: 'clear' };

export interface HistoryIndexMigrationResult {
  imported: number;
  resumed: boolean;
  complete: boolean;
}

/** Profile and visit-time indexed SQLite projection of the legacy JSON history store. */
export class HistoryIndexRepository {
  private readonly db: Database.Database;

  constructor(private readonly filePath: string, private readonly profileId: string) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    fs.chmodSync(path.dirname(filePath), 0o700);
    this.db = new Database(filePath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = FULL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS history_visits (
        profile_id TEXT NOT NULL,
        url TEXT NOT NULL,
        id TEXT NOT NULL,
        title TEXT NOT NULL,
        first_visit_time INTEGER NOT NULL,
        last_visit_time INTEGER NOT NULL,
        visit_count INTEGER NOT NULL,
        transition TEXT NOT NULL,
        origin TEXT,
        favicon TEXT,
        PRIMARY KEY (profile_id, url)
      );
      CREATE INDEX IF NOT EXISTS history_visits_profile_time
        ON history_visits(profile_id, last_visit_time DESC, url);
      CREATE INDEX IF NOT EXISTS history_visits_profile_origin_time
        ON history_visits(profile_id, origin, last_visit_time DESC);
      CREATE TABLE IF NOT EXISTS history_index_state (
        profile_id TEXT PRIMARY KEY NOT NULL,
        last_updated INTEGER NOT NULL,
        source_checksum TEXT NOT NULL,
        schema_version INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS history_index_migrations (
        profile_id TEXT PRIMARY KEY NOT NULL,
        source_checksum TEXT NOT NULL,
        source_last_updated INTEGER NOT NULL,
        cursor_url TEXT,
        imported_count INTEGER NOT NULL DEFAULT 0,
        complete INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS history_import_receipts (
        profile_id TEXT NOT NULL,
        checksum TEXT NOT NULL,
        imported_at INTEGER NOT NULL,
        PRIMARY KEY (profile_id, checksum)
      );
    `);
    fs.chmodSync(filePath, 0o600);
  }

  /** SQLite changes made by another connection since this connection opened. */
  public dataVersion(): number {
    return this.db.pragma('data_version', { simple: true }) as number;
  }

  public migrateLegacy(snapshot: HistoryData, sourceChecksum: string, batchSize = 500, maxBatches = Number.POSITIVE_INFINITY): HistoryIndexMigrationResult {
    const migration = this.db.prepare(
      'SELECT source_checksum, cursor_url, imported_count, complete FROM history_index_migrations WHERE profile_id = ?',
    ).get(this.profileId) as { source_checksum: string; cursor_url: string | null; imported_count: number; complete: number } | undefined;
    let resumed = Boolean(migration && migration.source_checksum === sourceChecksum && migration.complete === 0);
    if (!migration || migration.source_checksum !== sourceChecksum) {
      const start = this.db.transaction(() => {
        this.db.prepare('DELETE FROM history_visits WHERE profile_id = ?').run(this.profileId);
        this.db.prepare(`INSERT INTO history_index_migrations
          (profile_id, source_checksum, source_last_updated, cursor_url, imported_count, complete)
          VALUES (?, ?, ?, NULL, 0, 0)
          ON CONFLICT(profile_id) DO UPDATE SET source_checksum=excluded.source_checksum,
            source_last_updated=excluded.source_last_updated, cursor_url=NULL, imported_count=0, complete=0`)
          .run(this.profileId, sourceChecksum, snapshot.lastUpdated);
        this.db.prepare('DELETE FROM history_index_state WHERE profile_id = ?').run(this.profileId);
      });
      start();
      resumed = false;
    }

    const keys = Object.keys(snapshot.visits).sort();
    let cursor = migration?.source_checksum === sourceChecksum ? migration.cursor_url ?? undefined : undefined;
    let imported = migration?.source_checksum === sourceChecksum ? migration.imported_count : 0;
    const upsert = this.prepareUpsert();
    let batchCount = 0;
    const saveBatch = this.db.transaction((batch: string[]) => {
      for (const key of batch) upsert.run(this.bindVisit(snapshot.visits[key]));
      const nextCursor = batch[batch.length - 1];
      this.db.prepare(`UPDATE history_index_migrations SET cursor_url = ?, imported_count = imported_count + ?
        WHERE profile_id = ? AND source_checksum = ?`)
        .run(nextCursor, batch.length, this.profileId, sourceChecksum);
    });
    let next = keys.filter((key) => cursor === undefined || key > cursor).slice(0, batchSize);
    while (next.length) {
      saveBatch(next);
      cursor = next[next.length - 1];
      imported += next.length;
      batchCount += 1;
      if (batchCount >= maxBatches && keys.some((key) => key > cursor!)) {
        return { imported, resumed, complete: false };
      }
      next = keys.filter((key) => key > cursor!).slice(0, batchSize);
    }

    this.db.transaction(() => {
      this.db.prepare('DELETE FROM history_import_receipts WHERE profile_id = ?').run(this.profileId);
      const receipt = this.db.prepare('INSERT OR IGNORE INTO history_import_receipts(profile_id,checksum,imported_at) VALUES(?,?,?)');
      for (const checksum of snapshot.importBatchReceipts ?? []) receipt.run(this.profileId, checksum, snapshot.lastUpdated);
      this.db.prepare('UPDATE history_index_migrations SET complete = 1 WHERE profile_id = ? AND source_checksum = ?')
        .run(this.profileId, sourceChecksum);
      this.db.prepare(`INSERT INTO history_index_state(profile_id,last_updated,source_checksum,schema_version)
        VALUES(?,?,?,?) ON CONFLICT(profile_id) DO UPDATE SET last_updated=excluded.last_updated,
        source_checksum=excluded.source_checksum,schema_version=excluded.schema_version`)
        .run(this.profileId, snapshot.lastUpdated, sourceChecksum, snapshot.schemaVersion);
    })();
    return { imported, resumed, complete: true };
  }

  public loadSnapshot(): HistoryData | null {
    const state = this.db.prepare('SELECT last_updated, schema_version FROM history_index_state WHERE profile_id = ?')
      .get(this.profileId) as { last_updated: number; schema_version: number } | undefined;
    if (!state) return null;
    const rows = this.db.prepare(`SELECT id,url,title,first_visit_time,last_visit_time,visit_count,transition,origin,favicon
      FROM history_visits WHERE profile_id = ? ORDER BY url`).all(this.profileId) as Array<Record<string, unknown>>;
    const visits: Record<string, HistoryVisitRecord> = {};
    for (const row of rows) {
      const visit: HistoryVisitRecord = {
        id: String(row.id), url: String(row.url), title: String(row.title),
        firstVisitTime: Number(row.first_visit_time), lastVisitTime: Number(row.last_visit_time),
        visitCount: Number(row.visit_count), transition: String(row.transition) as HistoryVisitRecord['transition'],
        origin: typeof row.origin === 'string' ? row.origin : undefined,
        favicon: typeof row.favicon === 'string' ? row.favicon : undefined,
      };
      visits[visit.url] = visit;
    }
    const importBatchReceipts = (this.db.prepare(
      'SELECT checksum FROM history_import_receipts WHERE profile_id = ? ORDER BY imported_at DESC LIMIT 256',
    ).all(this.profileId) as Array<{ checksum: string }>).map(({ checksum }) => checksum);
    return { schemaVersion: Number(state.schema_version), profileId: this.profileId, visits, importBatchReceipts, lastUpdated: Number(state.last_updated) };
  }

  public hasImportReceipt(checksum: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM history_import_receipts WHERE profile_id = ? AND checksum = ?').get(this.profileId, checksum));
  }

  public apply(mutations: HistoryIndexMutation[], lastUpdated: number): void {
    if (!mutations.length) return;
    const upsert = this.prepareUpsert();
    this.db.transaction(() => {
      for (const mutation of mutations) {
        if (mutation.kind === 'upsert') upsert.run(this.bindVisit(mutation.visit));
        else if (mutation.kind === 'import-receipt') {
          this.db.prepare('INSERT OR IGNORE INTO history_import_receipts(profile_id,checksum,imported_at) VALUES(?,?,?)')
            .run(this.profileId, mutation.checksum, lastUpdated);
          this.db.prepare(`DELETE FROM history_import_receipts WHERE profile_id = ? AND checksum NOT IN (
            SELECT checksum FROM history_import_receipts WHERE profile_id = ? ORDER BY imported_at DESC LIMIT 256
          )`).run(this.profileId, this.profileId);
        }
        else if (mutation.kind === 'delete') this.db.prepare('DELETE FROM history_visits WHERE profile_id = ? AND url = ?').run(this.profileId, mutation.url);
        else if (mutation.kind === 'delete-range') this.db.prepare(
          'DELETE FROM history_visits WHERE profile_id = ? AND last_visit_time BETWEEN ? AND ?',
        ).run(this.profileId, mutation.startTime, mutation.endTime);
        else {
          this.db.prepare('DELETE FROM history_visits WHERE profile_id = ?').run(this.profileId);
          this.db.prepare('DELETE FROM history_import_receipts WHERE profile_id = ?').run(this.profileId);
        }
      }
      const migration = this.db.prepare('SELECT source_checksum FROM history_index_state WHERE profile_id = ?').get(this.profileId) as { source_checksum: string } | undefined;
      const checksum = migration?.source_checksum ?? 'runtime-mutations';
      this.db.prepare(`INSERT INTO history_index_state(profile_id,last_updated,source_checksum,schema_version)
        VALUES(?,?,?,1) ON CONFLICT(profile_id) DO UPDATE SET last_updated=excluded.last_updated,
        source_checksum=excluded.source_checksum,schema_version=excluded.schema_version`)
        .run(this.profileId, lastUpdated, checksum);
      this.db.prepare('UPDATE history_index_migrations SET complete = 1 WHERE profile_id = ?').run(this.profileId);
    })();
  }

  public query(options: HistoryQueryOptions = {}): HistoryQueryResult {
    const search = options.search || options.query || options.searchTerm;
    const clauses = ['profile_id = ?'];
    const bindings: Array<string | number> = [this.profileId];
    if (typeof options.startTime === 'number' && options.startTime > 0) {
      clauses.push('last_visit_time >= ?');
      bindings.push(options.startTime);
    }
    if (typeof options.endTime === 'number' && options.endTime > 0) {
      clauses.push('last_visit_time <= ?');
      bindings.push(options.endTime);
    }
    if (search?.trim()) {
      clauses.push('(instr(lower(title), lower(?)) > 0 OR instr(lower(url), lower(?)) > 0)');
      bindings.push(search.trim(), search.trim());
    }
    const where = clauses.join(' AND ');
    const totalCount = Number((this.db.prepare(`SELECT COUNT(*) AS count FROM history_visits WHERE ${where}`).get(...bindings) as { count: number }).count);
    const limit = typeof options.limit === 'number' && options.limit > 0 ? Math.floor(options.limit) : 50;
    const startIndex = typeof options.offset === 'number' && options.offset >= 0
      ? Math.floor(options.offset)
      : options.cursor && /^\d+$/.test(options.cursor) ? Number(options.cursor) : 0;
    const rows = this.db.prepare(`SELECT id,url,title,first_visit_time,last_visit_time,visit_count,transition,origin,favicon
      FROM history_visits WHERE ${where} ORDER BY last_visit_time DESC, url ASC LIMIT ? OFFSET ?`)
      .all(...bindings, limit, startIndex) as Array<Record<string, unknown>>;
    const items = rows.map((row) => ({
      id: String(row.id), url: String(row.url), title: String(row.title),
      firstVisitTime: Number(row.first_visit_time), lastVisitTime: Number(row.last_visit_time),
      visitCount: Number(row.visit_count), transition: String(row.transition) as HistoryVisitRecord['transition'],
      origin: typeof row.origin === 'string' ? row.origin : undefined,
      favicon: typeof row.favicon === 'string' ? row.favicon : undefined,
    }));
    const nextIndex = startIndex + limit;
    return { items, totalCount, hasMore: nextIndex < totalCount, nextCursor: nextIndex < totalCount ? String(nextIndex) : undefined };
  }

  public close(): void {
    this.db.close();
  }

  private prepareUpsert(): Database.Statement {
    return this.db.prepare(`INSERT INTO history_visits
      (profile_id,url,id,title,first_visit_time,last_visit_time,visit_count,transition,origin,favicon)
      VALUES(@profileId,@url,@id,@title,@firstVisitTime,@lastVisitTime,@visitCount,@transition,@origin,@favicon)
      ON CONFLICT(profile_id,url) DO UPDATE SET id=excluded.id,title=excluded.title,
        first_visit_time=excluded.first_visit_time,last_visit_time=excluded.last_visit_time,
        visit_count=excluded.visit_count,transition=excluded.transition,origin=excluded.origin,favicon=excluded.favicon`)
      ;
  }

  private bindVisit(visit: HistoryVisitRecord): Record<string, string | number | null> {
    return {
      profileId: this.profileId,
      id: visit.id,
      url: visit.url,
      title: visit.title,
      firstVisitTime: visit.firstVisitTime,
      lastVisitTime: visit.lastVisitTime,
      visitCount: visit.visitCount,
      transition: visit.transition,
      origin: visit.origin ?? null,
      favicon: visit.favicon ?? null,
    };
  }
}

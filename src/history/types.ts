export const HISTORY_STORE_KIND = 'browser-history';
export const CURRENT_HISTORY_SCHEMA_VERSION = 1;

export type HistoryTransitionType =
  | 'link'
  | 'typed'
  | 'auto_bookmark'
  | 'auto_subframe'
  | 'manual_subframe'
  | 'generated'
  | 'start_page'
  | 'form_submit'
  | 'reload'
  | 'keyword'
  | 'other';

export interface HistoryVisitRecord {
  id: string;
  url: string;
  title: string;
  firstVisitTime: number;
  lastVisitTime: number;
  visitCount: number;
  transition: HistoryTransitionType;
  origin?: string;
  favicon?: string;
}

export interface HistoryData {
  schemaVersion: number;
  profileId?: string;
  visits: Record<string, HistoryVisitRecord>; // Keyed by canonical URL
  /** Digests of imported batches already applied, bounded to the most recent 256. */
  importBatchReceipts?: string[];
  lastUpdated: number;
}

export interface HistoryQueryOptions {
  search?: string;
  query?: string;
  searchTerm?: string;
  startTime?: number;
  endTime?: number;
  limit?: number;
  offset?: number;
  cursor?: string;
}

export interface HistoryQueryResult {
  items: HistoryVisitRecord[];
  nextCursor?: string;
  totalCount: number;
  hasMore?: boolean;
}

export interface HistoryRetentionConfig {
  maxDays?: number; // e.g. 90
  retentionDays?: number; // alias
  maxEntries?: number; // e.g. 10000
}

export const DEFAULT_HISTORY_RETENTION: HistoryRetentionConfig = {
  maxDays: 90,
  retentionDays: 90,
  maxEntries: 10000,
};

export interface HistoryImportSummary {
  added: number;
  merged: number;
  ignored: number;
  failed: number;
}


export function validateHistoryVisitRecord(data: unknown): HistoryVisitRecord {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid HistoryVisitRecord: expected object.');
  }

  const v = data as Partial<HistoryVisitRecord>;
  if (typeof v.id !== 'string' || !v.id.trim()) {
    throw new Error('HistoryVisitRecord must have a valid id string.');
  }
  if (typeof v.url !== 'string' || !v.url.trim()) {
    throw new Error('HistoryVisitRecord must have a non-empty url string.');
  }
  if (typeof v.title !== 'string') {
    throw new Error('HistoryVisitRecord title must be a string.');
  }
  if (typeof v.firstVisitTime !== 'number' || v.firstVisitTime <= 0 || isNaN(v.firstVisitTime)) {
    throw new Error('HistoryVisitRecord firstVisitTime must be a positive number.');
  }
  if (typeof v.lastVisitTime !== 'number' || v.lastVisitTime <= 0 || isNaN(v.lastVisitTime)) {
    throw new Error('HistoryVisitRecord lastVisitTime must be a positive number.');
  }
  if (typeof v.visitCount !== 'number' || v.visitCount <= 0 || isNaN(v.visitCount)) {
    throw new Error('HistoryVisitRecord visitCount must be a positive integer.');
  }

  const validTransitions: HistoryTransitionType[] = [
    'link',
    'typed',
    'auto_bookmark',
    'auto_subframe',
    'manual_subframe',
    'generated',
    'start_page',
    'form_submit',
    'reload',
    'keyword',
    'other',
  ];
  if (!validTransitions.includes(v.transition as HistoryTransitionType)) {
    throw new Error(`Invalid history transition type: '${v.transition}'.`);
  }

  return {
    id: v.id.trim(),
    url: v.url.trim(),
    title: v.title,
    firstVisitTime: v.firstVisitTime,
    lastVisitTime: v.lastVisitTime,
    visitCount: Math.round(v.visitCount),
    transition: v.transition as HistoryTransitionType,
    origin: typeof v.origin === 'string' ? v.origin.trim() : undefined,
    favicon: typeof v.favicon === 'string' ? v.favicon.trim() : undefined,
  };
}

export function validateHistoryData(data: unknown): HistoryData {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid HistoryData: expected object.');
  }

  const h = data as Partial<HistoryData>;
  if (typeof h.schemaVersion !== 'number' || h.schemaVersion <= 0) {
    throw new Error('HistoryData schemaVersion must be a positive integer.');
  }
  if (h.schemaVersion > CURRENT_HISTORY_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported history schemaVersion: ${h.schemaVersion} (max supported: ${CURRENT_HISTORY_SCHEMA_VERSION})`
    );
  }

  if (!h.visits || typeof h.visits !== 'object' || Array.isArray(h.visits)) {
    throw new Error('HistoryData visits must be a dictionary object.');
  }

  const validatedVisits: Record<string, HistoryVisitRecord> = {};
  for (const [key, record] of Object.entries(h.visits)) {
    const validated = validateHistoryVisitRecord(record);
    validatedVisits[key] = validated;
  }

  return {
    schemaVersion: h.schemaVersion,
    profileId: typeof h.profileId === 'string' ? h.profileId : undefined,
    visits: validatedVisits,
    importBatchReceipts: Array.isArray(h.importBatchReceipts)
      ? [...new Set(h.importBatchReceipts.filter((item): item is string => typeof item === 'string' && /^[a-f0-9]{64}$/.test(item)))].slice(-256)
      : [],
    lastUpdated: typeof h.lastUpdated === 'number' && h.lastUpdated > 0 ? h.lastUpdated : Date.now(),
  };
}

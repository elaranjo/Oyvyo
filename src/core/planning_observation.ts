import { createHmac, randomBytes } from 'node:crypto';

// Host-only equality evidence. No raw value or digest is exported to a model,
// checkpoint, log or page; metadata-only mutations are not material changes.
const key = randomBytes(32);
const baselines = new WeakMap<object, string>();
export type PlanningObservationStatus = 'current' | 'changed' | 'unavailable' | 'retired';
export interface PlanningReadOptions { isCurrent: () => boolean; timeoutMs: number; }
interface ReadLease { result: Promise<PlanningObservationStatus>; settled: Promise<void>; retire: () => void; }
const reads = new WeakMap<object, ReadLease>();

function relevantTextProjection(text: string, query: string): string {
  const normalizeTerms = (value: string): Set<string> => new Set(value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(term => term.length >= 4));
  const terms = normalizeTerms(query);
  if (!terms.size) return text;
  const segments = text.split(/\r?\n+|(?<=[.!?])\s+/u).map(segment => segment.trim()).filter(Boolean);
  const relevant = segments.filter(segment => [...normalizeTerms(segment)].some(term => terms.has(term)));
  // Without a task anchor, retain the fail-closed whole-document comparison.
  return relevant.length ? relevant.join('\n') : text;
}

function fingerprint(value: unknown, query = ''): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const page = value as Record<string, unknown>;
  if (typeof page.url !== 'string' || typeof page.title !== 'string' || typeof page.text !== 'string' || !Array.isArray(page.fields)) return undefined;
  const stats = page.documentStats as { documentId?: unknown; documentRoots?: unknown } | undefined;
  if (!stats || typeof stats.documentId !== 'string' || !/^[a-f0-9]{32}$/.test(stats.documentId)) return undefined;
  try {
    return createHmac('sha256', key).update(JSON.stringify([page.url,page.title,relevantTextProjection(page.text, query),page.fields,
      page.width,page.height,page.scrollY,page.scrollHeight,stats.documentId,stats.documentRoots])).digest('hex');
  } catch { return undefined; }
}
export function rememberPlanningObservation(page: object, raw: unknown, query = ''): void {
  const hash = fingerprint(raw, query);
  if (hash) baselines.set(page, hash);
}
/** One outstanding read per physical manager, even after timeout/cancellation.
 * A retired read cannot publish its data or issue follow-up transport reads. */
export function watchPlanningObservation(options: {
  owner: object; page: object;
  query?: string;
  read: (lease: PlanningReadOptions) => Promise<unknown>;
  isCurrent: () => boolean;
  timeoutMs?: number;
}) {
  const baseline = baselines.get(options.page);
  const timeoutMs = options.timeoutMs ?? 1250;
  let closed = false;
  let own: ReadLease | undefined;
  const current = () => { try { return !closed && options.isCurrent(); } catch { return false; } };
  const start = (): Promise<PlanningObservationStatus> => {
    if (!current()) return Promise.resolve('retired');
    if (!baseline || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 5000 || reads.has(options.owner)) return Promise.resolve('unavailable');
    let live = true;
    let finish!: (value: PlanningObservationStatus) => void;
    let settled!: () => void;
    let timer: ReturnType<typeof setTimeout>;
    const result = new Promise<PlanningObservationStatus>(resolve => { finish = resolve; });
    const done = new Promise<void>(resolve => { settled = resolve; });
    const retire = () => { clearTimeout(timer); if (live) { live = false; finish('retired'); } };
    const lease: ReadLease = { result, settled: done, retire };
    own = lease; reads.set(options.owner, lease);
    timer = setTimeout(() => { if (live) { live = false; finish('unavailable'); } }, timeoutMs);
    void Promise.resolve().then(() => {
      if (!live || !current()) return undefined;
      return options.read({ isCurrent: () => live && current(), timeoutMs: Math.min(timeoutMs, 1000) });
    }).then(raw => {
      if (!live || !current()) { retire(); return; }
      const hash = fingerprint(raw, options.query);
      finish(!hash ? 'unavailable' : hash === baseline ? 'current' : 'changed');
      live = false;
    }).catch(() => { if (live) { live = false; finish(current() ? 'unavailable' : 'retired'); } }).finally(() => {
      clearTimeout(timer);
      if (reads.get(options.owner) === lease) reads.delete(options.owner);
      if (own === lease) own = undefined;
      settled();
    });
    return result;
  };
  return {
    async check(fresh = false): Promise<PlanningObservationStatus> {
      if (own) {
        const pending = own;
        const result = await pending.result;
        if (result !== 'current' || !fresh) return result;
        await pending.settled;
      }
      return start();
    },
    close(): void { closed = true; own?.retire(); },
  };
}

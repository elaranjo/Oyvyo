import { createHash } from 'crypto';
/** Read-only acquisition envelope. A failed window never exports its target cache. */
export interface ObservationWindowEvidence {
  schema_version: 1;
  document_id: string;
  document_graph_sha256: string;
  capture_epoch: number;
  status: 'consistent' | 'targets_unavailable';
  reason: 'context_changed' | 'capture_failed' | 'deadline' | null;
  attempts: number;
  target_count: number;
}
interface Witness { documentId?: string; documentEpoch?: number; documentGraph?: string; }
export async function acquireAgentObservation<P extends Witness, T>(options: {
  read: (structure: boolean) => Promise<P | undefined>;
  targets: () => Promise<T[]>;
  invalidate: () => void;
  current: () => boolean;
  signature: (page: P) => string;
  timeoutMs?: number;
}): Promise<{ page: P; targets: T[]; window: ObservationWindowEvidence } | undefined> {
  let latest: P | undefined;
  let reason: ObservationWindowEvidence['reason'] = 'capture_failed';
  const graph = (page: P): string => page.documentGraph ?? createHash('sha256').update(JSON.stringify([page.documentId])).digest('hex');
  const timeoutMs = options.timeoutMs ?? 5000;
  const witness = (page: P | undefined): page is P => Boolean(page && /^[a-f\d]{32}$/.test(page.documentId ?? '') &&
    Number.isSafeInteger(page.documentEpoch) && page.documentEpoch! >= 0);
  for (let attempt = 1; attempt <= 3; attempt++) {
    // Rapid retries can all land within a viewport/layout transition. Retire
    // stale targets first, then allow a bounded settling interval; never relax
    // the matching document/epoch/geometry checks or retain prior targets.
    if (attempt > 1 && reason === 'context_changed') {
      for (let tick = 0; tick < 6; tick++) {
        if (!options.current()) return undefined;
        await new Promise<void>(resolve => setTimeout(resolve, 25));
      }
    }
    latest = undefined;
    options.invalidate();
    if (!options.current()) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let closed = false;
    const interrupted = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { closed = true; options.invalidate(); reject(new Error('deadline')); }, timeoutMs);
      poll = setInterval(() => { if (!options.current()) { closed = true; options.invalidate(); reject(new Error('interrupted')); } }, 50);
    });
    const capture = async () => {
      const before = await options.read(false);
      if (closed || !options.current()) throw new Error('interrupted');
      if (!witness(before)) throw new Error('capture_failed');
      const targets = await options.targets();
      if (closed || !options.current()) throw new Error('interrupted');
      const after = await options.read(true);
      if (closed || !options.current()) throw new Error('interrupted');
      if (!witness(after)) throw new Error('capture_failed');
      latest = after;
      if (before.documentId !== after.documentId || before.documentEpoch !== after.documentEpoch || graph(before) !== graph(after) ||
          options.signature(before) !== options.signature(after)) throw new Error('context_changed');
      return { page: after, targets, window: { schema_version: 1 as const, document_id: after.documentId!,
        document_graph_sha256: graph(after), capture_epoch: after.documentEpoch!, status: 'consistent' as const, reason: null, attempts: attempt, target_count: targets.length } };
    };
    try { return await Promise.race([capture(), interrupted]); }
    catch (error) {
      options.invalidate();
      if (!options.current()) return undefined;
      reason = error instanceof Error && ['context_changed', 'deadline'].includes(error.message) ? error.message as 'context_changed' | 'deadline' : 'capture_failed';
    } finally {
      closed = true; if (timer) clearTimeout(timer); if (poll) clearInterval(poll);
    }
  }
  if (!witness(latest) || !options.current()) return undefined;
  return { page: latest, targets: [], window: { schema_version: 1, document_id: latest.documentId!,
    document_graph_sha256: graph(latest), capture_epoch: latest.documentEpoch!, status: 'targets_unavailable', reason, attempts: 3, target_count: 0 } };
}
export function validateObservationWindow(value: ObservationWindowEvidence, targetCount?: number): void {
  const keys = ['schema_version','document_id','document_graph_sha256','capture_epoch','status','reason','attempts','target_count'];
  if (!value || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value,key)) || value.schema_version !== 1 ||
      !/^[a-f\d]{32}$/.test(value.document_id) || !/^[a-f\d]{64}$/.test(value.document_graph_sha256) || !Number.isSafeInteger(value.capture_epoch) || value.capture_epoch < 0 ||
      !Number.isSafeInteger(value.attempts) || value.attempts < 1 || value.attempts > 3 ||
      !Number.isSafeInteger(value.target_count) || value.target_count < 0 || value.target_count > 120 ||
      (targetCount !== undefined && value.target_count !== targetCount) ||
      (value.status === 'consistent' ? value.reason !== null : value.status !== 'targets_unavailable' || value.target_count !== 0 ||
        value.attempts !== 3 || !['context_changed','capture_failed','deadline'].includes(value.reason ?? ''))) {
    throw new Error('Invalid observation acquisition window');
  }
}

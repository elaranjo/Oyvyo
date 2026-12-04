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
export type ObservationCaptureFailureReason = 'context_changed' | 'capture_failed' | 'deadline';
export interface ObservationCaptureUnavailable {
  attempts: number;
  reason: ObservationCaptureFailureReason;
  durationMs: number;
}
export const OBSERVATION_CAPTURE_POLICY = Object.freeze({
  maxAttempts: 5,
  totalDeadlineMs: 15_000,
  attemptTimeoutMs: 2_000,
  backoffBaseMs: 200,
  backoffMaxMs: 2_000,
});
export async function acquireAgentObservation<P extends Witness, T>(options: {
  read: (structure: boolean) => Promise<P | undefined>;
  targets: () => Promise<T[]>;
  invalidate: () => void;
  current: () => boolean;
  signature: (page: P) => string;
  shouldRetry?: (error: unknown) => boolean;
  onRetry?: (attempt: number, maxAttempts: number, reason: ObservationCaptureFailureReason) => void;
  onUnavailable?: (failure: ObservationCaptureUnavailable) => void;
  maxAttempts?: number;
  totalDeadlineMs?: number;
  attemptTimeoutMs?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  now?: () => number;
  wait?: (milliseconds: number) => Promise<void>;
  random?: () => number;
}): Promise<{ page: P; targets: T[]; window: ObservationWindowEvidence } | undefined> {
  let latest: P | undefined;
  let reason: ObservationCaptureFailureReason = 'capture_failed';
  const graph = (page: P): string => page.documentGraph ?? createHash('sha256').update(JSON.stringify([page.documentId])).digest('hex');
  const maxAttempts = options.maxAttempts ?? OBSERVATION_CAPTURE_POLICY.maxAttempts;
  const totalDeadlineMs = options.totalDeadlineMs ?? OBSERVATION_CAPTURE_POLICY.totalDeadlineMs;
  const attemptTimeoutMs = options.attemptTimeoutMs ?? OBSERVATION_CAPTURE_POLICY.attemptTimeoutMs;
  const backoffBaseMs = options.backoffBaseMs ?? OBSERVATION_CAPTURE_POLICY.backoffBaseMs;
  const backoffMaxMs = options.backoffMaxMs ?? OBSERVATION_CAPTURE_POLICY.backoffMaxMs;
  const now = options.now ?? (() => performance.now());
  const wait = options.wait ?? (milliseconds => new Promise<void>(resolve => setTimeout(resolve, milliseconds)));
  const random = options.random ?? Math.random;
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5 ||
      !Number.isFinite(totalDeadlineMs) || totalDeadlineMs <= 0 || totalDeadlineMs > 15_000 ||
      !Number.isFinite(attemptTimeoutMs) || attemptTimeoutMs <= 0 || attemptTimeoutMs > 2_000 ||
      !Number.isFinite(backoffBaseMs) || backoffBaseMs < 0 ||
      !Number.isFinite(backoffMaxMs) || backoffMaxMs < backoffBaseMs || backoffMaxMs > 2_000) throw new Error('Invalid observation retry policy');
  const startedAt = now();
  const deadlineAt = startedAt + totalDeadlineMs;
  const witness = (page: P | undefined): page is P => Boolean(page && /^[a-f\d]{32}$/.test(page.documentId ?? '') &&
    Number.isSafeInteger(page.documentEpoch) && page.documentEpoch! >= 0);
  let attempts = 0;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (!options.current()) return undefined;
    if (attempt > 1) {
      const backoffBudgetMs = deadlineAt - now();
      if (backoffBudgetMs <= 0) { reason = 'deadline'; break; }
      const exponential = Math.min(backoffMaxMs, backoffBaseMs * (2 ** (attempt - 2)));
      const boundedJitter = 0.8 + Math.max(0, Math.min(1, random())) * 0.4;
      await wait(Math.min(backoffBudgetMs, backoffMaxMs, Math.round(exponential * boundedJitter)));
      if (!options.current()) return undefined;
    }
    const remainingMs = deadlineAt - now();
    if (remainingMs <= 0) { reason = 'deadline'; break; }
    attempts = attempt;
    latest = undefined;
    options.invalidate();
    if (!options.current()) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let closed = false;
    const interrupted = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { closed = true; options.invalidate(); reject(new Error('deadline')); }, Math.min(attemptTimeoutMs, remainingMs));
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
      if (options.shouldRetry && !options.shouldRetry(error)) throw error;
      reason = error instanceof Error && ['context_changed', 'deadline'].includes(error.message) ? error.message as 'context_changed' | 'deadline' : 'capture_failed';
      if (attempt < maxAttempts && now() < deadlineAt) options.onRetry?.(attempt + 1, maxAttempts, reason);
    } finally {
      closed = true; if (timer) clearTimeout(timer); if (poll) clearInterval(poll);
    }
  }
  if (!options.current()) return undefined;
  const durationMs = Math.max(0, Math.round(now() - startedAt));
  if (!witness(latest)) {
    options.onUnavailable?.({ attempts, reason: now() >= deadlineAt ? 'deadline' : reason, durationMs });
    return undefined;
  }
  return { page: latest, targets: [], window: { schema_version: 1, document_id: latest.documentId!,
    document_graph_sha256: graph(latest), capture_epoch: latest.documentEpoch!, status: 'targets_unavailable', reason, attempts, target_count: 0 } };
}
export function validateObservationWindow(value: ObservationWindowEvidence, targetCount?: number): void {
  const keys = ['schema_version','document_id','document_graph_sha256','capture_epoch','status','reason','attempts','target_count'];
  if (!value || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value,key)) || value.schema_version !== 1 ||
      !/^[a-f\d]{32}$/.test(value.document_id) || !/^[a-f\d]{64}$/.test(value.document_graph_sha256) || !Number.isSafeInteger(value.capture_epoch) || value.capture_epoch < 0 ||
      !Number.isSafeInteger(value.attempts) || value.attempts < 1 || value.attempts > OBSERVATION_CAPTURE_POLICY.maxAttempts ||
      !Number.isSafeInteger(value.target_count) || value.target_count < 0 || value.target_count > 120 ||
      (targetCount !== undefined && value.target_count !== targetCount) ||
      (value.status === 'consistent' ? value.reason !== null : value.status !== 'targets_unavailable' || value.target_count !== 0 ||
        !['context_changed','capture_failed','deadline'].includes(value.reason ?? ''))) {
    throw new Error('Invalid observation acquisition window');
  }
}

/** Optional display progress. It never carries an ACK, decision or task state. */
export type PlanningActivityPhase = 'local_planning' | 'external_planning' | 'local_assistance_review' | 'external_assistance_review';
/** Transport location does not by itself mean escalation to another assessor. */
export function planningActivityProgressPhase(phase: PlanningActivityPhase): 'planning' | 'recovery' {
  return phase === 'local_assistance_review' || phase === 'external_assistance_review' ? 'recovery' : 'planning';
}
export interface PlanningActivityScope {
  task_id: string; profile_id: string; tab_id: string; objective_revision: number; generation: number; observation_fingerprint: string;
}
export type PlanningActivity = Readonly<PlanningActivityScope & { phase: PlanningActivityPhase }>;
const fields = ['task_id', 'profile_id', 'tab_id', 'objective_revision', 'generation', 'observation_fingerprint'] as const;
const phases: readonly string[] = ['local_planning', 'external_planning', 'local_assistance_review', 'external_assistance_review'];
const record = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
export function parsePlanningActivity(value: unknown, requestId: string, scope: PlanningActivityScope): PlanningActivity | null | undefined {
  if (!record(value) || value.type !== 'planning_activity' || Object.keys(value).length !== 2 || !record(value.payload)) return undefined;
  const p = value.payload;
  if (Object.keys(p).length !== 2 || p.target_request_id !== requestId || !Object.hasOwn(p, 'activity')) return undefined;
  if (p.activity === null) return null;
  const a = p.activity;
  if (!record(a) || Object.keys(a).length !== 7 || fields.some(key => a[key] !== scope[key]) || typeof a.phase !== 'string' || !phases.includes(a.phase)) return undefined;
  if (![a.objective_revision, a.generation].every(v => Number.isSafeInteger(v) && Number(v) > 0) ||
      typeof a.observation_fingerprint !== 'string' || !/^[a-f\d]{64}$/.test(a.observation_fingerprint) ||
      // eslint-disable-next-line no-control-regex -- Protocol IDs intentionally reject all C0/C1 control characters.
      [a.task_id, a.profile_id, a.tab_id].some(id => typeof id !== 'string' || !id || Buffer.byteLength(id, 'utf8') > 128 || /[\u0000-\u001f\u007f-\u009f]/u.test(id))) return undefined;
  return Object.freeze({ ...scope, phase: a.phase as PlanningActivityPhase });
}
/** One outstanding read; no task/model retries or work after retirement. */
export function observePlanningActivity(options: {
  requestId: string; scope: PlanningActivityScope; isCurrent: () => boolean;
  read: () => Promise<unknown>; receive: (activity: PlanningActivity) => void;
}): () => void {
  const scope = Object.freeze({ ...options.scope });
  let closed = false, lastPhase: PlanningActivityPhase | undefined, delayMs = 200;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    if (closed) return;
    timer = setTimeout(() => { void tick(); }, delayMs);
    timer.unref?.();
  };
  const tick = async () => {
    if (closed) return;
    try {
      if (!options.isCurrent()) { closed = true; return; }
      const raw = await options.read();
      if (closed) return;
      if (!options.isCurrent()) { closed = true; return; }
      const activity = parsePlanningActivity(raw, options.requestId, scope);
      if (activity && activity.phase !== lastPhase) {
        lastPhase = activity.phase; delayMs = 200; options.receive(activity);
      } else delayMs = Math.min(delayMs * 2, 1000);
    } catch { delayMs = Math.min(delayMs * 2, 1000); /* Display progress cannot retry task work. */ }
    finally { schedule(); }
  };
  schedule();
  return () => { closed = true; if (timer) clearTimeout(timer); };
}

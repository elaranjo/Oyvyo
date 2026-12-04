/** Catalog entries are advisory historical metadata. They contain no command,
 * consent, observation or permission to resume a task. */
export interface OperationalRecoveryEntry {
  task_id: string;
  objective_revision: number;
  revision: number;
  record_sha256: string;
  objective: string;
  needs_user_input: boolean;
  stage: 'planning' | 'proposed' | 'authorized' | 'dispatch_reserved' | 'operation_reported' | 'effect_assessed' | 'goal_assessed';
  disposition: 'active' | 'suspended';
  budget: { action_used: number; action_limit: number; planning_used: number; planning_limit: number };
  active_owner: boolean;
}
export interface OperationalRecoveryCatalog { schema_version: 1; profile_id: string; entries: OperationalRecoveryEntry[] }
const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const keys = (v: Record<string, unknown>, fields: string[]) => Object.keys(v).length === fields.length && fields.every(f => Object.hasOwn(v, f));
export const isRecoveryProfile = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const integer = (v: unknown, min = 0): v is number => Number.isSafeInteger(v) && (v as number) >= min;
function isEntry(v: unknown): v is OperationalRecoveryEntry {
  if (!object(v) || !keys(v, ['task_id', 'objective_revision', 'revision', 'record_sha256', 'objective', 'needs_user_input', 'stage', 'disposition', 'budget', 'active_owner']) ||
      !isRecoveryProfile(v.task_id) || !integer(v.objective_revision, 1) || !integer(v.revision, 1) ||
      typeof v.record_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(v.record_sha256) ||
      typeof v.objective !== 'string' || !v.objective.trim() || Buffer.byteLength(v.objective) > 16384 || v.objective.includes('\0') || v.objective.toLowerCase().includes('[private-input:') ||
      typeof v.needs_user_input !== 'boolean' || typeof v.active_owner !== 'boolean' ||
      !['planning', 'proposed', 'authorized', 'dispatch_reserved', 'operation_reported', 'effect_assessed', 'goal_assessed'].includes(v.stage as string) ||
      !['active', 'suspended'].includes(v.disposition as string) || !object(v.budget) || !keys(v.budget, ['action_used', 'action_limit', 'planning_used', 'planning_limit'])) return false;
  const b = v.budget;
  return integer(b.action_used) && integer(b.action_limit, 1) && b.action_used <= b.action_limit && b.action_limit <= 0xffffffff &&
    integer(b.planning_used) && integer(b.planning_limit, 1) && b.planning_used <= b.planning_limit && b.planning_limit <= 0xffffffff;
}
export function parseOperationalRecoveryCatalog(value: unknown, profileId: string): OperationalRecoveryCatalog {
  if (!isRecoveryProfile(profileId) || !object(value) || !keys(value, ['schema_version', 'profile_id', 'entries']) || value.schema_version !== 1 || value.profile_id !== profileId ||
      !Array.isArray(value.entries) || value.entries.length > 128 || !value.entries.every(isEntry) || new Set(value.entries.map(e => e.task_id)).size !== value.entries.length) {
    throw new Error('Invalid operational recovery catalog');
  }
  return structuredClone(value) as unknown as OperationalRecoveryCatalog;
}

/** Host-prepared opaque references; values and registry ownership stay in main. */
export interface RecoveryRestoredField { id: string; text: string }
export interface RecoveryReentryReferences { objective: string; fields?: RecoveryRestoredField[] }
const privateReferences = /\[private-input:v1:[a-f0-9]{32}\]/g;
const referenceText = (value: unknown): value is string => typeof value === 'string' && Buffer.byteLength(value) <= 16384 && !value.includes('\0') &&
  !value.replace(privateReferences, '').toLowerCase().includes('[private-input:');
export function hasCanonicalRecoveryFieldOrder(fields: readonly { id: string }[]): boolean {
  if (fields.length < 2 || fields.length > 106 || fields[0].id !== 'objective' || fields[1].id !== 'strategy' || new Set(fields.map(f => f.id)).size !== fields.length) return false;
  let index = 2;
  if (fields[index]?.id === 'pending_expectation') index++;
  while (fields[index]?.id.startsWith('attempt:')) {
    const match = /^attempt:([a-zA-Z0-9_-]{1,128}):hypothesis$/.exec(fields[index].id);
    if (!match || fields[index + 1]?.id !== `attempt:${match[1]}:expected_effect` || fields[index + 2]?.id !== `attempt:${match[1]}:strategy`) return false;
    index += 3;
  }
  if (fields[index]?.id === 'next_requirement:missing_delivery' && fields[index + 1]?.id === 'next_requirement:next_step') index += 2;
  return index === fields.length;
}
export function isRecoveryReentryReferences(value: unknown): value is RecoveryReentryReferences {
  if (!object(value) || !keys(value, ['objective', ...(Object.hasOwn(value, 'fields') ? ['fields'] : [])]) || !referenceText(value.objective)) return false;
  if (Object.hasOwn(value, 'fields')) {
    if (!Array.isArray(value.fields) || Array.from(value.fields).some(field => !object(field) || !keys(field, ['id', 'text']) || typeof field.id !== 'string' || !referenceText(field.text)) ||
        !hasCanonicalRecoveryFieldOrder(value.fields) || value.fields[0].text !== value.objective) return false;
    return value.fields.some(field => field.text.replace(privateReferences, '') !== field.text);
  }
  return !value.objective.includes('[redacted]') && value.objective.replace(privateReferences, '') !== value.objective;
}
/** Exact slot restoration, including Unicode/public suffixes and repeated slots. */
export function restoresRecoveryText(original: string, restored: string): boolean {
  const pieces = original.split('[redacted]');
  if (pieces.length < 2 || !restored.startsWith(pieces[0])) return false;
  let remaining = restored.slice(pieces[0].length);
  for (const suffix of pieces.slice(1)) {
    const reference = remaining.slice(0, 51);
    if (!/^\[private-input:v1:[a-f0-9]{32}\]$/.test(reference) || !remaining.slice(51).startsWith(suffix)) return false;
    remaining = remaining.slice(51 + suffix.length);
  }
  return remaining.length === 0;
}
export function recoveryReentryMatchesObjective(original: string, value: unknown): value is RecoveryReentryReferences {
  return isRecoveryReentryReferences(value) && value.fields === undefined && restoresRecoveryText(original, value.objective);
}
export function sameRecoveryReentry(a: RecoveryReentryReferences | undefined, b: RecoveryReentryReferences | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return isRecoveryReentryReferences(a) && isRecoveryReentryReferences(b) && a.objective === b.objective && (a.fields === undefined || b.fields === undefined
    ? a.fields === b.fields : a.fields.length === b.fields.length && a.fields.every((field, i) => field.id === b.fields![i].id && field.text === b.fields![i].text));
}

export interface RecoveryAdmissionRequest {
  reentry?: RecoveryReentryReferences;
  attempt_id?: string;
  profile_id: string; objective_revision: number; revision: number; record_sha256: string;
  target: { profile_id: string; tab_id: string; window_id: string };
  cloud_enabled: boolean; decision: 'recover';
  expected_budget: OperationalRecoveryEntry['budget']; expected_stage: OperationalRecoveryEntry['stage']; expected_missing_input: boolean;
}
export interface RecoveryAdmissionReceipt {
  schema_version: 1; task_id: string; source: RecoveryAdmissionRequest;
  claimed_revision: number; claimed_sha256: string; prior_stage: OperationalRecoveryEntry['stage']; observation_floor: number;
  needs_user_input: boolean; budget: OperationalRecoveryEntry['budget'];
}
const budgetFields = ['action_used', 'action_limit', 'planning_used', 'planning_limit'] as const;
export function isRecoveryAdmissionRequest(v: unknown): v is RecoveryAdmissionRequest {
  if (!object(v) || !keys(v, ['profile_id', 'objective_revision', 'revision', 'record_sha256', 'target', 'cloud_enabled', 'decision', 'expected_budget', 'expected_stage', 'expected_missing_input', ...(Object.hasOwn(v,'attempt_id')?['attempt_id']:[]), ...(Object.hasOwn(v,'reentry')?['reentry']:[])]) ||
      v.attempt_id !== undefined && !isRecoveryProfile(v.attempt_id) ||
      Object.hasOwn(v, 'reentry') && (!v.expected_missing_input || !isRecoveryReentryReferences(v.reentry)) ||
      !isRecoveryProfile(v.profile_id) || !object(v.target) || !keys(v.target, ['profile_id', 'tab_id', 'window_id']) || v.target.profile_id !== v.profile_id ||
      !isRecoveryProfile(v.target.tab_id) || !isRecoveryProfile(v.target.window_id) || v.decision !== 'recover' || typeof v.cloud_enabled !== 'boolean' ||
      typeof v.expected_missing_input !== 'boolean' || !integer(v.revision, 1) || v.revision >= Number.MAX_SAFE_INTEGER) return false;
  return isEntry({ task_id: 'header', objective_revision: v.objective_revision, revision: v.revision, record_sha256: v.record_sha256, objective: 'Recovery metadata',
    needs_user_input: v.expected_missing_input, stage: v.expected_stage, disposition: 'suspended', budget: v.expected_budget, active_owner: false });
}
export function validateRecoveryAdmissionReply(v: unknown, state: any, taskId: string, request: RecoveryAdmissionRequest): RecoveryAdmissionReceipt {
  const invalid = (): never => { throw new Error('Invalid operational recovery admission receipt'); };
  if (!object(v) || !keys(v, ['schema_version', 'task_id', 'source', 'claimed_revision', 'claimed_sha256', 'prior_stage', 'observation_floor', 'needs_user_input', 'budget']) ||
      v.schema_version !== 1 || v.task_id !== taskId || !isRecoveryAdmissionRequest(v.source) || !isRecoveryAdmissionRequest(request) ||
      v.claimed_revision !== request.revision + 1 || typeof v.claimed_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(v.claimed_sha256) || !integer(v.observation_floor) || v.observation_floor >= Number.MAX_SAFE_INTEGER ||
      v.prior_stage !== request.expected_stage || v.needs_user_input !== (request.expected_missing_input && !request.reentry) || !object(v.budget)) return invalid();
  for (const key of ['profile_id', 'objective_revision', 'revision', 'record_sha256', 'cloud_enabled', 'decision', 'expected_stage', 'expected_missing_input', 'attempt_id'] as const) {
    if (v.source[key] !== request[key]) return invalid();
  }
  if (!sameRecoveryReentry(v.source.reentry, request.reentry)) return invalid();
  for (const key of ['profile_id', 'tab_id', 'window_id'] as const) if (v.source.target[key] !== request.target[key]) return invalid();
  for (const key of budgetFields) if (v.source.expected_budget[key] !== request.expected_budget[key] || v.budget[key] !== request.expected_budget[key]) return invalid();
  if (!keys(v.budget, [...budgetFields]) || state?.task_id !== taskId || state.status !== 'Suspended' || state.step_count !== request.expected_budget.action_used || state.last_action !== null || state.active_url !== '') return invalid();
  return structuredClone(v) as unknown as RecoveryAdmissionReceipt;
}

export interface RecoveryObservationBinding {
  schema_version: 1; window_id: string; objective_revision: number; claimed_revision: number; claimed_sha256: string;
}
export function isRecoveryObservationBinding(v: unknown): v is RecoveryObservationBinding {
  return object(v) && keys(v, ['schema_version', 'window_id', 'objective_revision', 'claimed_revision', 'claimed_sha256']) && v.schema_version === 1 &&
    isRecoveryProfile(v.window_id) && integer(v.objective_revision, 1) && integer(v.claimed_revision, 1) && typeof v.claimed_sha256 === 'string' && /^[a-f0-9]{64}$/.test(v.claimed_sha256);
}

/** Local authority, never transmitted to renderer/model or journal. */
export interface RecoveryAttemptHandle { taskId: string; token: string }
export interface RecoveryAbandonReceipt {
  schema_version: 1; task_id: string; admission: RecoveryAdmissionRequest;
  stage: 'not_admitted' | 'admitted' | 'finalized'; revision: number; record_sha256: string;
}
export function sameRecoveryAdmission(a: RecoveryAdmissionRequest, b: RecoveryAdmissionRequest): boolean {
  if (!isRecoveryAdmissionRequest(a) || !isRecoveryAdmissionRequest(b)) return false;
  return sameRecoveryReentry(a.reentry, b.reentry) && (['profile_id','objective_revision','revision','record_sha256','cloud_enabled','decision','expected_stage','expected_missing_input','attempt_id'] as const).every(k => a[k] === b[k]) &&
    (['profile_id','tab_id','window_id'] as const).every(k => a.target[k] === b.target[k]) && budgetFields.every(k => a.expected_budget[k] === b.expected_budget[k]);
}
export function validateRecoveryAbandonReceipt(value: unknown, taskId: string, admission: RecoveryAdmissionRequest): RecoveryAbandonReceipt {
  if (!object(value) || !keys(value, ['schema_version','task_id','admission','stage','revision','record_sha256']) || value.schema_version !== 1 || value.task_id !== taskId ||
      !isRecoveryAdmissionRequest(value.admission) || !sameRecoveryAdmission(value.admission, admission) || !integer(value.revision, 1) ||
      typeof value.record_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.record_sha256)) throw new Error('Invalid recovery attempt retirement receipt');
  const offset = { not_admitted: 0, admitted: 1, finalized: 2 }[value.stage as string];
  if (offset === undefined || value.revision !== admission.revision + offset || !Number.isSafeInteger(value.revision) ||
      offset === 0 && value.record_sha256 !== admission.record_sha256) throw new Error('Invalid recovery attempt retirement stage');
  return structuredClone(value) as unknown as RecoveryAbandonReceipt;
}

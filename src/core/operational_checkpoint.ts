import type { TaskAcknowledgement } from './task_acknowledgement';

export type CheckpointStorage = { kind: 'normal'; profile_id: string } | { kind: 'private'; profile_id: string; partition: string };
export interface CheckpointText { text: string; needs_user_input: boolean }
export interface CheckpointScope { task_id: string; profile_id: string; tab_id: string; objective_revision: number; generation: number; observation_fingerprint: string | null }
export type CheckpointRequest = { phase: 'prepare'; storage: CheckpointStorage } |
  { phase: 'commit'; storage: CheckpointStorage; source_sha256: string; expected_revision: number; texts: CheckpointText[] };
export interface PreparedCheckpoint { dispatch_action_id?: string; phase: 'prepared'; schema_version: 1; scope: CheckpointScope; storage: CheckpointStorage; source_sha256: string; expected_revision: number; texts: string[] }
export interface CommittedCheckpoint { dispatch_action_id?: string; phase: 'committed'; schema_version: 1; scope: CheckpointScope; storage: CheckpointStorage; source_sha256: string; revision: number; record_sha256: string }
export interface RecoveryDeliverySelection { window_id: string; scope: CheckpointScope; revision: number; record_sha256: string }
export interface RecoveryDeliveryRelease { schema_version: 1; selection: RecoveryDeliverySelection; disposition: 'recoverable' | 'delivered'; revision: number; record_sha256: string }
export function sameRecoveryDeliverySelection(a: RecoveryDeliverySelection, b: RecoveryDeliverySelection): boolean {
  return a.window_id === b.window_id && a.revision === b.revision && a.record_sha256 === b.record_sha256 && sameCheckpointScope(a.scope,b.scope);
}
export function validateRecoveryDeliveryRelease(value: unknown, expected: RecoveryDeliverySelection): RecoveryDeliveryRelease {
  if (!object(value) || !keys(value,['schema_version','selection','disposition','revision','record_sha256']) || value.schema_version !== 1 ||
      !isRecoveryDeliverySelection(value.selection) || !sameRecoveryDeliverySelection(value.selection,expected) || !uint(value.revision) || !hash(value.record_sha256) ||
      !(value.disposition === 'recoverable' && value.revision === expected.revision && value.record_sha256 === expected.record_sha256 ||
        value.disposition === 'delivered' && value.revision === expected.revision + 1 && value.record_sha256 !== expected.record_sha256)) throw new Error('Invalid completed recovery owner release receipt');
  return structuredClone(value) as unknown as RecoveryDeliveryRelease;
}
export interface CheckpointExpectation { phase: 'prepare' | 'commit'; scope: CheckpointScope; storage: CheckpointStorage; sourceSha256?: string; revision?: number; dispatchActionId?: string }
const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const keys = (v: Record<string, unknown>, fields: string[]) => Object.keys(v).length === fields.length && fields.every(field => Object.hasOwn(v, field));
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const uint = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === 'string' && Buffer.byteLength(v) <= 16384 && !v.includes('\0');
export function isRecoveryDeliverySelection(v: unknown): v is RecoveryDeliverySelection {
  return object(v) && keys(v, ['window_id', 'scope', 'revision', 'record_sha256']) && id(v.window_id) && uint(v.revision) && v.revision > 0 && v.revision < Number.MAX_SAFE_INTEGER && hash(v.record_sha256) &&
    object(v.scope) && keys(v.scope, ['task_id', 'profile_id', 'tab_id', 'objective_revision', 'generation', 'observation_fingerprint']) &&
    id(v.scope.task_id) && id(v.scope.profile_id) && id(v.scope.tab_id) && uint(v.scope.objective_revision) && v.scope.objective_revision > 0 &&
    uint(v.scope.generation) && v.scope.generation > 0 && hash(v.scope.observation_fingerprint);
}
export function isCheckpointStorage(v: unknown): v is CheckpointStorage {
  return object(v) && id(v.profile_id) && (v.kind === 'normal' ? keys(v, ['kind', 'profile_id']) :
    v.kind === 'private' && keys(v, ['kind', 'profile_id', 'partition']) && typeof v.partition === 'string' && /^private:[a-zA-Z0-9_-]{1,128}$/.test(v.partition));
}
export function sameCheckpointStorage(a: CheckpointStorage, b: CheckpointStorage): boolean {
  return a.kind === b.kind && a.profile_id === b.profile_id && (a.kind === 'normal' || b.kind === 'private' && a.partition === b.partition);
}
/** Resolve a trusted context's partition; IDs alone never identify privacy. */
export function taskStorageForProfile(context: { id: string; partition: string }): CheckpointStorage {
  if (!id(context.id)) throw new Error('Invalid task storage profile');
  if (context.partition === `persist:profile-${context.id}`) return { kind: 'normal', profile_id: context.id };
  const storage = { kind: 'private' as const, profile_id: context.id, partition: context.partition };
  if (!isCheckpointStorage(storage)) throw new Error('Unrecognized task profile partition');
  return storage;
}
export function isCheckpointText(v: unknown): v is CheckpointText {
  return object(v) && keys(v, ['text', 'needs_user_input']) && text(v.text) && !v.text.toLowerCase().includes('[private-input:') && typeof v.needs_user_input === 'boolean';
}
export function checkpointScope(known: TaskAcknowledgement): CheckpointScope {
  return { task_id: known.task_id, profile_id: known.profile_id, tab_id: known.tab_id, objective_revision: known.objective_revision,
    generation: known.observation_generation, observation_fingerprint: known.observation_fingerprint };
}
export function sameCheckpointScope(a: CheckpointScope, b: CheckpointScope): boolean {
  return Object.keys(a).every(field => a[field as keyof CheckpointScope] === b[field as keyof CheckpointScope]);
}
export function checkpointExpectation(v: unknown, known: TaskAcknowledgement, dispatchActionId?: unknown): CheckpointExpectation {
  const invalid = (): never => { throw new Error('Invalid operational checkpoint request'); };
  if (!object(v) || !isCheckpointStorage(v.storage) || v.storage.profile_id !== known.profile_id) return invalid();
  if (dispatchActionId !== undefined && (!id(dispatchActionId) || known.observation_generation < 1 || known.action_id !== null && (dispatchActionId !== known.action_id || known.action_generation !== known.observation_generation))) return invalid();
  const purpose = dispatchActionId !== undefined ? { dispatchActionId: dispatchActionId as string } : {};
  if (v.phase === 'prepare' && keys(v, ['phase', 'storage'])) return { ...purpose, phase: 'prepare', storage: structuredClone(v.storage), scope: checkpointScope(known) };
  if (v.phase !== 'commit' || !keys(v, ['phase', 'storage', 'source_sha256', 'expected_revision', 'texts']) || !hash(v.source_sha256) ||
      !uint(v.expected_revision) || v.expected_revision >= Number.MAX_SAFE_INTEGER || !Array.isArray(v.texts) || v.texts.length < 2 || v.texts.length > 106 || !v.texts.every(isCheckpointText)) return invalid();
  return { ...purpose, phase: 'commit', storage: structuredClone(v.storage), scope: checkpointScope(known), sourceSha256: v.source_sha256, revision: v.expected_revision };
}
export function validateCheckpointReply(v: unknown, expected: CheckpointExpectation): PreparedCheckpoint | CommittedCheckpoint {
  const invalid = (): never => { throw new Error('Invalid operational checkpoint reply'); };
  if (!object(v) || v.schema_version !== 1 || !isCheckpointStorage(v.storage) || !sameCheckpointStorage(v.storage, expected.storage) ||
      !object(v.scope) || !keys(v.scope, ['task_id', 'profile_id', 'tab_id', 'objective_revision', 'generation', 'observation_fingerprint']) ||
      !sameCheckpointScope(expected.scope, v.scope as unknown as CheckpointScope) || !hash(v.source_sha256)) return invalid();
  if (expected.dispatchActionId !== undefined ? v.dispatch_action_id !== expected.dispatchActionId : Object.hasOwn(v, 'dispatch_action_id')) return invalid();
  const purposeFields = expected.dispatchActionId !== undefined ? ['dispatch_action_id'] : [];
  if (expected.phase === 'prepare') {
    if (v.phase !== 'prepared' || !keys(v, [...purposeFields, 'phase', 'schema_version', 'scope', 'storage', 'source_sha256', 'expected_revision', 'texts']) ||
        !uint(v.expected_revision) || v.expected_revision >= Number.MAX_SAFE_INTEGER || !Array.isArray(v.texts) || v.texts.length < 2 || v.texts.length > 106 || !v.texts.every(text)) return invalid();
  } else if (v.phase !== 'committed' || !keys(v, [...purposeFields, 'phase', 'schema_version', 'scope', 'storage', 'source_sha256', 'revision', 'record_sha256']) ||
      v.source_sha256 !== expected.sourceSha256 || !uint(v.revision) || v.revision !== expected.revision! + 1 || !hash(v.record_sha256)) return invalid();
  return structuredClone(v) as unknown as PreparedCheckpoint | CommittedCheckpoint;
}

/** Retire expired opaque references after host minimization. */
export function minimizeCheckpointText(original: string, minimized: CheckpointText): CheckpointText {
  if (!object(minimized) || !keys(minimized, ['text', 'needs_user_input']) || !text(minimized.text) || typeof minimized.needs_user_input !== 'boolean') throw new Error('Invalid minimized checkpoint text');
  const result = { text: minimized.text.replace(/\[private-input:[^\]]*(?:\]|$)/gi, '[redacted]'),
    needs_user_input: minimized.needs_user_input || original.toLowerCase().includes('[private-input:') };
  if (!isCheckpointText(result)) throw new Error('Invalid minimized checkpoint text');
  return result;
}

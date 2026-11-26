import { isBrowserToolScope, type BrowserToolScope } from './browser_task_contracts';

/** A host-selected destination, never a replay or an extension of execution authority. */
export interface TerminalTaskContinuation {
  schema_version: 1;
  before: BrowserToolScope;
  action_id: string;
  command_sha256: string;
  evidence_sha256: string;
  target: { profile_id: string; tab_id: string; window_id: string };
}
export interface TerminalBindingReceipt {
  continuation: TerminalTaskContinuation;
  awaiting_observation: true;
  action_budget_used: number;
  action_budget_limit: number;
  planning_calls_used: number;
  planning_calls_limit: number;
}
const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const keys = (v: Record<string, unknown>, fields: string[]) => Object.keys(v).length === fields.length && fields.every(field => Object.hasOwn(v, field));
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const hash = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const uint = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 0xffffffff;
export function isTerminalTaskContinuation(v: unknown): v is TerminalTaskContinuation {
  return object(v) && keys(v, ['schema_version', 'before', 'action_id', 'command_sha256', 'evidence_sha256', 'target']) &&
    v.schema_version === 1 && isBrowserToolScope(v.before) && id(v.action_id) && hash(v.command_sha256) && hash(v.evidence_sha256) &&
    object(v.target) && keys(v.target, ['profile_id', 'tab_id', 'window_id']) && id(v.target.profile_id) &&
    id(v.target.tab_id) && id(v.target.window_id) && v.target.profile_id === v.before.profile_id;
}
export function sameTerminalContinuation(a: TerminalTaskContinuation, b: TerminalTaskContinuation): boolean {
  return Object.keys(a.before).every(key => a.before[key as keyof BrowserToolScope] === b.before[key as keyof BrowserToolScope]) &&
    a.schema_version === b.schema_version && a.action_id === b.action_id && a.command_sha256 === b.command_sha256 && a.evidence_sha256 === b.evidence_sha256 &&
    a.target.profile_id === b.target.profile_id && a.target.tab_id === b.target.tab_id && a.target.window_id === b.target.window_id;
}
export function isTerminalBindingReceipt(v: unknown, expected: TerminalTaskContinuation, budget: { used: number; limit: number }): v is TerminalBindingReceipt {
  if (!object(v) || !keys(v, ['continuation', 'awaiting_observation', 'action_budget_used', 'action_budget_limit', 'planning_calls_used', 'planning_calls_limit']) ||
      !isTerminalTaskContinuation(v.continuation) || !sameTerminalContinuation(v.continuation, expected) || v.awaiting_observation !== true ||
      !uint(v.action_budget_used) || !uint(v.action_budget_limit) || !uint(v.planning_calls_used) || !uint(v.planning_calls_limit)) return false;
  return v.action_budget_used === budget.used && v.action_budget_limit === budget.limit && v.action_budget_used <= v.action_budget_limit &&
    v.planning_calls_used <= v.planning_calls_limit;
}

/** Host-only session checkpoint; no approval, physical target or private input authority. */
export interface TerminalContinuationContext {
  schemaVersion: 1;
  taskId: string;
  objectiveRevision: number;
  objective: string;
  strategy: string;
}
export function isTerminalContinuationContext(value: unknown, taskId: string, revision: number): value is TerminalContinuationContext {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as TerminalContinuationContext;
  const fields = ['schemaVersion', 'taskId', 'objectiveRevision', 'objective', 'strategy'];
  const text = (item: unknown): item is string => typeof item === 'string' && item.trim().length > 0 && Buffer.byteLength(item) <= 16384 && !item.toLowerCase().includes('[private-input:');
  return Object.keys(v).length === fields.length && fields.every(key => Object.hasOwn(v, key)) && v.schemaVersion === 1 &&
    v.taskId === taskId && v.objectiveRevision === revision && Number.isSafeInteger(revision) && revision >= 1 && text(v.objective) && text(v.strategy);
}

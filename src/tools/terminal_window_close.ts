import { createHash } from 'crypto';
import { isBrowserToolScope, type BrowserToolScope } from './browser_task_contracts';

/** Terminal native facts: never an AgentObserve page or permission to close. */
export interface TerminalWindowCloseEvidence {
  schema_version: 1;
  before: BrowserToolScope;
  action_id: string;
  command_sha256: string;
  state: { kind: 'window_close_prepared'; tab_ids: string[]; active_tab_id: string }
    | { kind: 'window_close_observed'; tab_ids: string[]; active_tab_id: string | null; window_destroyed: boolean; closing_tab_destroyed: boolean };
}
const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const keys = (v: Record<string, unknown>, names: string[]) => Object.keys(v).length === names.length && names.every(name => Object.hasOwn(v, name));
const identity = (v: unknown): v is string => typeof v === 'string' && Boolean(v.trim()) && Buffer.byteLength(v) <= 128 && !/\p{Cc}|[\uD800-\uDFFF]/u.test(v);
export function isTerminalWindowCloseEvidence(v: unknown): v is TerminalWindowCloseEvidence {
  if (!object(v) || !keys(v, ['schema_version', 'before', 'action_id', 'command_sha256', 'state']) || v.schema_version !== 1 ||
      !isBrowserToolScope(v.before) || !identity(v.action_id) || typeof v.command_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(v.command_sha256) || !object(v.state)) return false;
  const s = v.state;
  if (!Array.isArray(s.tab_ids) || s.tab_ids.length > 128 || !s.tab_ids.every(identity) || new Set(s.tab_ids).size !== s.tab_ids.length ||
      !(s.active_tab_id === null || identity(s.active_tab_id) && s.tab_ids.includes(s.active_tab_id))) return false;
  if (s.kind === 'window_close_prepared') return keys(s, ['kind', 'tab_ids', 'active_tab_id']) && s.tab_ids.length === 1 && s.tab_ids[0] === v.before.tab_id && s.active_tab_id === v.before.tab_id;
  return s.kind === 'window_close_observed' && keys(s, ['kind', 'tab_ids', 'active_tab_id', 'window_destroyed', 'closing_tab_destroyed']) &&
    typeof s.window_destroyed === 'boolean' && typeof s.closing_tab_destroyed === 'boolean' &&
    !(s.closing_tab_destroyed && s.tab_ids.includes(v.before.tab_id)) &&
    (!s.window_destroyed || s.closing_tab_destroyed && s.tab_ids.length === 0 && s.active_tab_id === null);
}
export function terminalWindowCloseDigest(value: TerminalWindowCloseEvidence): string {
  if (!isTerminalWindowCloseEvidence(value)) throw new Error('Invalid terminal window evidence');
  const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) : object(v) ? Object.fromEntries(Object.keys(v).sort().map(key => [key, canonical(v[key])])) : v;
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}
/** Correlation only; the caller must first establish the actual admitted pending close. */
export function confirmsTerminalWindowClose(prepared: TerminalWindowCloseEvidence, after: TerminalWindowCloseEvidence): boolean {
  if (!isTerminalWindowCloseEvidence(prepared) || !isTerminalWindowCloseEvidence(after) || prepared.state.kind !== 'window_close_prepared' || after.state.kind !== 'window_close_observed') return false;
  return Object.keys(prepared.before).every(key => prepared.before[key as keyof BrowserToolScope] === after.before[key as keyof BrowserToolScope]) &&
    prepared.action_id === after.action_id && prepared.command_sha256 === after.command_sha256 &&
    after.state.window_destroyed && after.state.closing_tab_destroyed && after.state.tab_ids.length === 0 && after.state.active_tab_id === null;
}

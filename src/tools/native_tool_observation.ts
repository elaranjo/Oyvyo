import { createHash } from 'crypto';
import { isBrowserToolScope, type BrowserToolScope } from './browser_task_contracts';
export type NativeToolState = {kind:'clipboard_url';matches:boolean}
  | {kind:'page_file';format:'html_only'|'html_complete'|'mhtml';document_bytes:number;document_sha256:string;asset_files:number;asset_bytes:number;bundle_sha256:string}
  | { kind: 'pdf_file'; bytes: number; sha256: string }
  | { kind: 'zoom'; factor: number; default_factor: number }
  | { kind: 'find_result'; request_id: number; matches: number; active_match_ordinal: number; final_update: boolean }
  | { kind: 'tabs'; tab_ids: string[]; active_tab_id: string | null }
  | { kind: 'tab_creation'; previous_tab_ids: string[]; tab_ids: string[]; active_tab_id: string; created_tab_id: string }
  | { kind: 'tab_close_handover'; tab_ids: string[]; active_tab_id: string; closing_tab_id: string }
  | { kind: 'tab_self_close'; tab_ids: string[]; active_tab_id: string; closing_tab_id: string }
  | { kind: 'unavailable'; reason: 'context_changed' | 'result_pending' | 'not_observable' | 'request_replaced' | 'service_unavailable' };
export interface NativeToolObservation { schema_version: 1; before: BrowserToolScope; action_id: string; command_sha256: string; state: NativeToolState }
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const keys = (value: Record<string, unknown>, names: string[]) => Object.keys(value).length === names.length && names.every(key => Object.hasOwn(value, key));
const uint = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 0xffff_ffff;
export function isNativeToolObservation(value: unknown): value is NativeToolObservation {
  if (!object(value) || !keys(value, ['schema_version', 'before', 'action_id', 'command_sha256', 'state']) || value.schema_version !== 1 || !isBrowserToolScope(value.before) ||
      typeof value.action_id !== 'string' || !value.action_id.trim() || Buffer.byteLength(value.action_id, 'utf8') > 128 || /\p{Cc}|[\uD800-\uDFFF]/u.test(value.action_id) ||
      typeof value.command_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.command_sha256) || !object(value.state)) return false;
  const state = value.state;
  switch (state.kind) {
    case 'clipboard_url':return keys(state,['kind','matches'])&&typeof state.matches==='boolean';
    case 'tab_self_close': return keys(state, ['kind', 'tab_ids', 'active_tab_id', 'closing_tab_id']) &&
      isNativeToolObservation({ ...value, state: { kind: 'tabs', tab_ids: state.tab_ids, active_tab_id: state.active_tab_id } }) &&
      state.closing_tab_id === value.before.tab_id && typeof state.active_tab_id === 'string' && state.active_tab_id !== value.before.tab_id;
    case 'tab_close_handover': return keys(state, ['kind', 'tab_ids', 'active_tab_id', 'closing_tab_id']) &&
      isNativeToolObservation({ ...value, state: { kind: 'tabs', tab_ids: state.tab_ids, active_tab_id: state.active_tab_id } }) &&
      Array.isArray(state.tab_ids) && state.closing_tab_id === value.before.tab_id && state.tab_ids.includes(value.before.tab_id) &&
      typeof state.active_tab_id === 'string' && state.active_tab_id !== value.before.tab_id;
    case 'tab_creation': return keys(state, ['kind', 'previous_tab_ids', 'tab_ids', 'active_tab_id', 'created_tab_id']) &&
      isNativeToolObservation({ ...value, state: { kind: 'tabs', tab_ids: state.tab_ids, active_tab_id: state.active_tab_id } }) &&
      Array.isArray(state.previous_tab_ids) && Array.isArray(state.tab_ids) && new Set(state.previous_tab_ids).size === state.previous_tab_ids.length &&
      state.previous_tab_ids.includes(value.before.tab_id) && !state.previous_tab_ids.includes(state.created_tab_id) &&
      state.previous_tab_ids.length + 1 === state.tab_ids.length && state.previous_tab_ids.every(id => (state.tab_ids as unknown[]).includes(id)) &&
      state.active_tab_id === state.created_tab_id && state.tab_ids.includes(state.created_tab_id);
    case 'page_file': return keys(state,['kind','format','document_bytes','document_sha256','asset_files','asset_bytes','bundle_sha256']) &&
      ['html_only','html_complete','mhtml'].includes(state.format as string) && Number.isSafeInteger(state.document_bytes) && (state.document_bytes as number)>0 &&
      typeof state.document_sha256==='string' && /^[a-f0-9]{64}$/.test(state.document_sha256) && typeof state.bundle_sha256==='string' && /^[a-f0-9]{64}$/.test(state.bundle_sha256) &&
      uint(state.asset_files) && Number.isSafeInteger(state.asset_bytes) && (state.asset_bytes as number)>=0 && (state.asset_files!==0||state.asset_bytes===0) &&
      (state.format==='html_complete'||state.asset_files===0&&state.asset_bytes===0);
    case 'pdf_file': return keys(state, ['kind', 'bytes', 'sha256']) && Number.isSafeInteger(state.bytes) && (state.bytes as number) >= 8 &&
      typeof state.sha256 === 'string' && /^[a-f0-9]{64}$/.test(state.sha256);
    case 'zoom': return keys(state, ['kind', 'factor', 'default_factor']) && [state.factor, state.default_factor].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0.25 && n <= 5);
    case 'find_result': return keys(state, ['kind', 'request_id', 'matches', 'active_match_ordinal', 'final_update']) && [state.request_id, state.matches, state.active_match_ordinal].every(uint) &&
      (state.active_match_ordinal as number) <= (state.matches as number) && typeof state.final_update === 'boolean';
    case 'tabs': return keys(state, ['kind', 'tab_ids', 'active_tab_id']) && Array.isArray(state.tab_ids) && state.tab_ids.length <= 128 && new Set(state.tab_ids).size === state.tab_ids.length &&
      state.tab_ids.every(id => typeof id === 'string' && Boolean(id.trim()) && Buffer.byteLength(id) <= 128 && !/\p{Cc}|[\uD800-\uDFFF]/u.test(id)) &&
      (state.active_tab_id === null || typeof state.active_tab_id === 'string' && state.tab_ids.includes(state.active_tab_id));
    case 'unavailable': return keys(state, ['kind', 'reason']) && ['context_changed', 'result_pending', 'not_observable', 'request_replaced', 'service_unavailable'].includes(state.reason as string);
    default: return false;
  }
}
export function nativeToolObservationDigest(value: NativeToolObservation): string {
  if (!isNativeToolObservation(value)) throw new Error('Invalid native tool observation');
  const canonical = (item: any): any => object(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => [key, canonical(value)])) : item;
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

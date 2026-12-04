import type { RecoveryInputCatalog } from '../core/operational_recovery_inputs';
import type { OperationalRecoveryEntry } from '../core/operational_recovery';
export interface OperationalRecoveryDestination {profile_id:string;window_id:string;tab_id:string;origin:string}
export interface OperationalRecoveryReference {taskId:string;revision:number;recordSha256:string}
export type OperationalRecoveryResumeResponse={success:boolean;error?:string};
export type OperationalRecoveryDiscardResponse={success:boolean;error?:string;profileId?:string;partition?:string};
export type OperationalRecoveryListResponse={success:true;profileId:string;partition:string;availability:'available'|'private_context';reentryAvailable?:boolean;fieldReentryAvailable?:boolean;entries:OperationalRecoveryEntry[];destination:OperationalRecoveryDestination|null}|{success:false;error:string;code?:string};

export interface RecoveryFieldValues { id: string; values: string[] }
export type OperationalRecoveryInputsResponse = {success:true;profileId:string;partition:string;inputs:RecoveryInputCatalog;destination:OperationalRecoveryDestination}|{success:false;error:string};
export interface OperationalRecoveryReentryInput { values: string[]; fields?: RecoveryFieldValues[]; destination: OperationalRecoveryDestination }
export interface OperationalRecoveryReentryRequest extends OperationalRecoveryReference, OperationalRecoveryReentryInput {}
/** Main-only validation. Never return values or accept renderer-selected scope. */
export function parseRecoveryReentryInput(value: unknown): OperationalRecoveryReentryInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>, d = input.destination;
  if (Object.keys(input).length !== (input.fields === undefined ? 2 : 3) || !Object.hasOwn(input, 'values') || !Object.hasOwn(input, 'destination') || !Array.isArray(input.values) ||
      (input.fields === undefined ? !input.values.length || input.values.length > 32 || Array.from(input.values).some(v => typeof v !== 'string' || !v || Buffer.byteLength(v) > 4096) : input.values.length !== 0 || !validRecoveryFieldValues(input.fields)) ||
      !d || typeof d !== 'object' || Array.isArray(d)) return null;
  const target = d as Record<string, unknown>;
  if (Object.keys(target).length !== 4 || !['profile_id', 'window_id', 'tab_id', 'origin'].every(k => Object.hasOwn(target, k)) ||
      !['profile_id', 'window_id', 'tab_id'].every(k => typeof target[k] === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(target[k] as string)) || typeof target.origin !== 'string' || Buffer.byteLength(target.origin) > 2048) return null;
  try { const url = new URL(target.origin); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.origin !== target.origin) return null; }
  catch { return null; }
  return { values: [...input.values] as string[], ...(input.fields === undefined ? {} : {fields: structuredClone(input.fields) as RecoveryFieldValues[]}), destination: { ...target } as unknown as OperationalRecoveryDestination };
}
export function sameRecoveryDestination(a: OperationalRecoveryDestination, b: OperationalRecoveryDestination): boolean {
  return a.profile_id === b.profile_id && a.window_id === b.window_id && a.tab_id === b.tab_id && a.origin === b.origin;
}
export const RECOVERY_INPUT_CAPABILITIES = ['agent.recovery-input-reference.v1', 'agent.private-input.v1', 'profile.recovered-delivery-release.v1', 'profile.operational-recovery-abandon.v1', 'agent.operational-recovery-attempt-id.v1'] as const;

export const RECOVERY_FIELD_CAPABILITIES = [...RECOVERY_INPUT_CAPABILITIES.filter(cap => cap !== 'agent.recovery-input-reference.v1'), 'agent.recovery-input-fields.v1', 'profile.operational-recovery-inputs.v1'] as const;
export function clearRecoveryReentry(input: unknown): void {
  if (!input || typeof input !== 'object') return;
  const value = input as Partial<OperationalRecoveryReentryInput>;
  if (Array.isArray(value.values)) value.values.fill('');
  if (Array.isArray(value.fields)) for (const field of value.fields) if (field && Array.isArray(field.values)) field.values.fill('');
}
export function validRecoveryFieldValues(value: unknown): value is RecoveryFieldValues[] {
  if (!Array.isArray(value) || !value.length || value.length > 106) return false;
  let bytes = 0; const seen = new Set<string>(), distinct = new Set<string>();
  for (const field of Array.from(value)) {
    if (!field || typeof field !== 'object' || Object.keys(field).length !== 2 || !Object.hasOwn(field, 'id') || !Object.hasOwn(field, 'values') ||
        typeof field.id !== 'string' || !field.id || field.id.length > 160 || seen.has(field.id) || !Array.isArray(field.values) || !field.values.length || field.values.length > 1638) return false;
    seen.add(field.id);
    for (const text of Array.from(field.values)) {
      if (typeof text !== 'string' || !text || Buffer.byteLength(text) > 4096) return false;
      distinct.add(text); bytes += Buffer.byteLength(text);
      if (distinct.size > 32 || bytes > 262144) return false;
    }
  }
  return true;
}
export function recoveryFieldValuesMatchCatalog(fields: RecoveryFieldValues[], catalog: RecoveryInputCatalog): boolean {
  if (!validRecoveryFieldValues(fields) || catalog.availability !== 'available') return false;
  const required = catalog.fields.filter(field => field.needs_user_input);
  return fields.length === required.length && fields.every((field, index) => field.id === required[index].id && field.values.length === (required[index].text.match(/\[redacted\]/g)?.length ?? 0));
}

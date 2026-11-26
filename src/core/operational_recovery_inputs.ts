import { isRecoveryProfile, hasCanonicalRecoveryFieldOrder, isRecoveryReentryReferences, restoresRecoveryText, type RecoveryReentryReferences, type OperationalRecoveryEntry } from './operational_recovery';

export interface RecoveryInputSelection {
  profile_id: string; task_id: string; objective_revision: number; revision: number; record_sha256: string;
}
export interface RecoveryInputField { id: string; text: string; needs_user_input: boolean }
export interface RecoveryInputCatalog {
  schema_version: 1;
  selection: RecoveryInputSelection;
  availability: 'available' | 'legacy_coverage_unavailable';
  fields: RecoveryInputField[];
}
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const keys = (value: Record<string, unknown>, names: string[]) => Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
/** A read-only snapshot, bound to the exact offered checkpoint, never admission. */
export function parseRecoveryInputCatalog(value: unknown, profileId: string, entry: OperationalRecoveryEntry): RecoveryInputCatalog {
  const invalid = (): never => { throw new Error('Invalid recovery input catalog'); };
  if (!isRecoveryProfile(profileId) || entry.active_owner || !object(value) || !keys(value, ['schema_version', 'selection', 'availability', 'fields']) ||
      value.schema_version !== 1 || !object(value.selection) || !keys(value.selection, ['profile_id', 'task_id', 'objective_revision', 'revision', 'record_sha256']) ||
      value.selection.profile_id !== profileId || value.selection.task_id !== entry.task_id || value.selection.objective_revision !== entry.objective_revision ||
      value.selection.revision !== entry.revision || value.selection.record_sha256 !== entry.record_sha256 ||
      !['available', 'legacy_coverage_unavailable'].includes(String(value.availability)) || !Array.isArray(value.fields) || value.fields.length > 106) return invalid();
  const fields = value.fields;
  if (value.availability === 'legacy_coverage_unavailable') {
    if (fields.length) return invalid();
  } else {
    if (fields.length < 2) return invalid();
    const seen = new Set<string>();
    for (const field of fields) {
      if (!object(field) || !keys(field, ['id', 'text', 'needs_user_input']) || typeof field.id !== 'string' || seen.has(field.id) ||
          typeof field.text !== 'string' || Buffer.byteLength(field.text) > 16384 || field.text.includes('\0') || field.text.toLowerCase().includes('[private-input:') ||
          typeof field.needs_user_input !== 'boolean' || !field.text.trim() && !/^attempt:[a-zA-Z0-9_-]{1,128}:hypothesis$/.test(field.id)) return invalid();
      seen.add(field.id);
    }
    if (fields[0].id !== 'objective' || fields[1].id !== 'strategy' || fields[0].text !== entry.objective || fields.some(field => field.needs_user_input) !== entry.needs_user_input) return invalid();
    if (!hasCanonicalRecoveryFieldOrder(fields)) return invalid();
  }
  return structuredClone(value) as unknown as RecoveryInputCatalog;
}

/** Complete reference-only replacement over one checked, current source catalog. */
export function recoveryReentryMatchesCatalog(profileId: string, entry: OperationalRecoveryEntry, value: unknown, catalog: unknown): value is RecoveryReentryReferences {
  if (!isRecoveryReentryReferences(value) || !value.fields || !entry.needs_user_input) return false;
  let source: RecoveryInputCatalog;
  try { source = parseRecoveryInputCatalog(catalog, profileId, entry); } catch { return false; }
  return source.availability === 'available' && source.fields.length === value.fields.length && source.fields.every((field, index) => {
    const restored = value.fields![index];
    return field.id === restored.id && (field.needs_user_input ? restoresRecoveryText(field.text, restored.text) : field.text === restored.text);
  });
}

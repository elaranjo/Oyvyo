/** Read-only evidence request. A reference is never a DOM selector or an action target. */
export interface StructureReadRequest {
  reference: string;
  start_utf16: number;
  max_utf16: number;
}
export interface StructureCaptureHint { group: 'regions' | 'blocks' | 'controls'; index: number; }
export interface StructureReadReceipt {
  source_reference: string;
  result_reference: string | null;
  start_utf16: number;
  read_utf16: number;
  total_utf16: number | null;
  status: 'available' | 'unavailable';
  source_partial?: boolean;
  reason: 'reference_unavailable' | 'context_changed' | 'fragment_changed' | 'range_unavailable' | null;
}
export const STRUCTURE_REFERENCE_PATTERN = '^[rbca]-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}-[0-9]+$';
export const STRUCTURE_READ_SCHEMA = {
  type: ['object', 'null'], properties: {
    reference: { type: 'string', pattern: STRUCTURE_REFERENCE_PATTERN, maxLength: 96 },
    start_utf16: { type: 'integer', minimum: 0, maximum: 2_000_000 },
    max_utf16: { type: 'integer', minimum: 1, maximum: 4096 },
  }, required: ['reference', 'start_utf16', 'max_utf16'], additionalProperties: false,
} as const;
export function parseStructureRead(value: unknown): StructureReadRequest {
  const v = value as StructureReadRequest;
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== 3 ||
      !['reference', 'start_utf16', 'max_utf16'].every(key => Object.hasOwn(v, key)) ||
      typeof v.reference !== 'string' || v.reference.length > 96 || !new RegExp(STRUCTURE_REFERENCE_PATTERN).test(v.reference) ||
      !Number.isSafeInteger(v.start_utf16) || v.start_utf16 < 0 || v.start_utf16 > 2_000_000 ||
      !Number.isSafeInteger(v.max_utf16) || v.max_utf16 < 1 || v.max_utf16 > 4096) throw new Error('Invalid structural evidence read');
  return { reference: v.reference, start_utf16: v.start_utf16, max_utf16: v.max_utf16 };
}

export function validateStructureReadReceipt(value: StructureReadReceipt, fragments: Array<{ reference: string; text: string }>): void {
  const keys = ['source_reference', 'result_reference', 'start_utf16', 'read_utf16', 'total_utf16', 'status', 'reason'];
  if (value && Object.hasOwn(value, 'source_partial')) keys.push('source_partial');
  if (!value || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) throw new Error('Invalid structural read receipt');
  parseStructureRead({ reference: value.source_reference, start_utf16: value.start_utf16, max_utf16: 1 });
  if (Object.hasOwn(value, 'source_partial') && (typeof value.source_partial !== 'boolean' || value.status !== 'available')) throw new Error('Invalid structural source coverage');
  const match = fragments.find(item => item.reference === value.result_reference);
  const available = value.status === 'available' && value.reason === null && match &&
    Number.isSafeInteger(value.total_utf16) && value.total_utf16! >= 0 && value.total_utf16! <= 2_000_000 &&
    value.read_utf16 === match.text.length && value.read_utf16 <= 4096 && value.start_utf16 + value.read_utf16 <= value.total_utf16!;
  const unavailable = value.status === 'unavailable' && value.result_reference === null && value.read_utf16 === 0 && value.total_utf16 === null &&
    ['reference_unavailable', 'context_changed', 'fragment_changed', 'range_unavailable'].includes(value.reason ?? '');
  if (!available && !unavailable) throw new Error('Invalid structural read receipt');
}

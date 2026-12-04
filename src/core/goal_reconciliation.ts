import { parseStructureRead, STRUCTURE_READ_SCHEMA, type StructureReadRequest } from './structure_read';
/** Advisory model evidence. Never a command or an authorization. */
export interface TaskNextRequirement {
  kind: 'action' | 'observation';
  missing_delivery: string;
  next_step: string;
  read?: StructureReadRequest;
  source_id?: number;
}

export const NEXT_REQUIREMENT_SCHEMA = {
  type: ['object', 'null'],
  properties: {
    kind: { type: 'string', enum: ['action', 'observation'] },
    missing_delivery: { type: 'string', minLength: 1, maxLength: 400 },
    next_step: { type: 'string', minLength: 1, maxLength: 400 },
    read: STRUCTURE_READ_SCHEMA,
  },
  // Structured Outputs requires every declared field to be required. A null
  // read retains the previous meaning of an omitted optional evidence read.
  required: ['kind', 'missing_delivery', 'next_step', 'read'],
  additionalProperties: false,
} as const;

export function parseNextRequirement(value: unknown, status: 'complete' | 'pending' | 'uncertain'): TaskNextRequirement | undefined {
  if (value === null) {
    if (status === 'pending') throw new Error('Pending delivery requires a next requirement');
    return undefined;
  }
  if (status === 'complete' || !value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Next requirement conflicts with delivery status');
  }
  const entry = value as Record<string, unknown>;
  const keys = ['kind', 'missing_delivery', 'next_step'];
  if (Object.hasOwn(entry, 'read')) keys.push('read');
  if (Object.hasOwn(entry, 'source_id')) keys.push('source_id');
  const sourceId = entry.source_id;
  if (sourceId != null && (typeof sourceId !== 'number' || !Number.isInteger(sourceId) || sourceId < 1 || sourceId > 32)) {
    throw new Error('Invalid document reading reference');
  }
  if (status === 'uncertain' && entry.kind === 'action') throw new Error('Uncertain delivery requires observation instead of action');
  if (Object.keys(entry).length !== keys.length || keys.some(key => !Object.hasOwn(entry, key)) ||
      !['action', 'observation'].includes(String(entry.kind)) ||
      ['missing_delivery', 'next_step'].some(key => typeof entry[key] !== 'string' ||
        !(entry[key] as string).trim() || Array.from(entry[key] as string).length > 400 || (entry[key] as string).includes('\0'))) {
    throw new Error('Invalid next requirement contract');
  }
  const read = entry.read == null ? undefined : parseStructureRead(entry.read);
  if (read && entry.kind !== 'observation') throw new Error('A structural read requires observation');
  return { kind: entry.kind as TaskNextRequirement['kind'], missing_delivery: entry.missing_delivery as string, next_step: entry.next_step as string, ...(read ? { read } : {}), ...(typeof sourceId === 'number' ? { source_id: sourceId } : {}) };
}

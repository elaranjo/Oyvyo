import { NEXT_REQUIREMENT_SCHEMA } from './goal_reconciliation';
import { STRUCTURE_READ_SCHEMA, STRUCTURE_REFERENCE_PATTERN } from './structure_read';

export const COMPLETION_DECISION_SCHEMA = {
  type: "object",
  properties: {
    next_requirement: NEXT_REQUIREMENT_SCHEMA,
    status: { type: "string", enum: ["complete", "pending", "uncertain"] },
    completed: { type: "boolean" },
    quote: { type: ["string", "null"] },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    evidence: { type: "array", items: { type: "string", enum: ["page_after", "visual_after", "native_after"] }, minItems: 1 },
    explanation: { type: "string", minLength: 1, maxLength: 800 }
  },
  required: ["status", "completed", "quote", "confidence", "evidence", "explanation", "next_requirement"],
  additionalProperties: false
} as const;

export const COMPLETION_ANSWER_SCHEMA = {
  type: 'object', properties: { schema_version: { type: 'integer', const: 1 }, text: { type: 'string', minLength: 1, maxLength: 4000 } },
  required: ['schema_version', 'text'], additionalProperties: false,
} as const;

export function completionDecisionSchema(withAnswer = false, sourceCount = 0, observedReferences?: readonly string[]): Record<string, unknown> {
  const schema = withAnswer ? { ...COMPLETION_DECISION_SCHEMA,
    properties: { ...COMPLETION_DECISION_SCHEMA.properties, answer: { anyOf: [COMPLETION_ANSWER_SCHEMA, { type: 'null' }] } },
    required: [...COMPLETION_DECISION_SCHEMA.required, 'answer'],
  } : COMPLETION_DECISION_SCHEMA;
  const references = observedReferences === undefined ? undefined : [...new Set(observedReferences)]
    .filter(reference => new RegExp(STRUCTURE_REFERENCE_PATTERN).test(reference)).slice(0, 16);
  const observationRead = references === undefined ? STRUCTURE_READ_SCHEMA : references.length === 0 ? { type: 'null' } : {
    anyOf: [{ type: 'null' }, { ...STRUCTURE_READ_SCHEMA, type: 'object', properties: { ...STRUCTURE_READ_SCHEMA.properties,
      reference: { ...STRUCTURE_READ_SCHEMA.properties.reference, enum: references } } }],
  };
  const requirement = (kind: 'action' | 'observation') => ({
    type: 'object', properties: { ...NEXT_REQUIREMENT_SCHEMA.properties, kind: { type: 'string', const: kind },
      read: kind === 'action' ? { type: 'null' } : observationRead,
      ...(sourceCount ? { source_id: { type: ['integer', 'null'], minimum: 1, maximum: sourceCount,
        description: 'Select the ID of the historical document to visit when visiting it is the next step. For all other steps use null.' } } : {}) },
    required: [...NEXT_REQUIREMENT_SCHEMA.required, ...(sourceCount ? ['source_id'] : [])], additionalProperties: false,
  });
  return { ...schema, properties: { ...schema.properties,
    next_requirement: { anyOf: [{ type: 'null' }, requirement('action'), requirement('observation')] },
    ...(sourceCount ? { source_quotes: { type: 'array', maxItems: sourceCount,
      items: { type: 'object', properties: { id: { type: 'integer', minimum: 1, maximum: sourceCount }, quote: { type: 'string' } },
        required: ['id', 'quote'], additionalProperties: false } } } : {}) },
    required: [...schema.required, ...(sourceCount ? ['source_quotes'] : [])] };
}

/** Local generation shapes. Answer-bearing output is selected only after
 * negotiation; parsing, source checks and Rust still decide validity. */
export function localCompletionSchema(nativeObserved: boolean, withAnswer = false): Record<string, unknown> {
  const requirement = (kind: 'action' | 'observation') => ({
    type: 'object',
    properties: { ...NEXT_REQUIREMENT_SCHEMA.properties, kind: { type: 'string', const: kind },
      ...(kind === 'action' ? { read: { type: 'null' } } : {}) },
    required: [...NEXT_REQUIREMENT_SCHEMA.required], additionalProperties: false,
  });
  // Every local assessment must cite page_after. Native evidence is available
  // only when the host actually supplied its correlated readback. No pixels.
  const evidence = nativeObserved
    ? [['page_after'], ['page_after', 'native_after'], ['native_after', 'page_after']]
    : [['page_after']];
  const branch = (status: 'complete' | 'pending' | 'uncertain', quote: Record<string, unknown>, next: Record<string, unknown>, citations = evidence) => ({
    type: 'object',
    properties: {
      status: { type: 'string', const: status },
      completed: { type: 'boolean', const: status === 'complete' },
      // Bound only generated citations so repetition cannot consume the answer
      // budget. Observation/read context and user-facing answer stay unchanged.
      quote: { ...quote, ...(quote.type === 'null' ? {} : { maxLength: 512 }) },
      confidence: COMPLETION_DECISION_SCHEMA.properties.confidence,
      evidence: { type: 'array', enum: citations },
      explanation: COMPLETION_DECISION_SCHEMA.properties.explanation,
      next_requirement: next,
      ...(withAnswer ? { answer: status === 'complete' ? COMPLETION_ANSWER_SCHEMA : { type: 'null' } } : {}),
    },
    required: [...COMPLETION_DECISION_SCHEMA.required, ...(withAnswer ? ['answer'] : [])], additionalProperties: false,
  });
  const branches = [
    branch('complete', { type: 'string', minLength: 1 }, { type: 'null' }),
    branch('pending', { type: ['string', 'null'] }, { anyOf: [{ $ref: '#/$defs/action' }, { $ref: '#/$defs/observation' }] }),
    branch('uncertain', { type: ['string', 'null'] }, { anyOf: [{ type: 'null' }, { $ref: '#/$defs/observation' }] }),
  ];
  if (nativeObserved) branches.push(branch('complete', { type: 'null' }, { type: 'null' }, evidence.filter(items => items.includes('native_after'))));
  return { type: 'object', anyOf: branches, $defs: { action: requirement('action'), observation: requirement('observation') } };
}

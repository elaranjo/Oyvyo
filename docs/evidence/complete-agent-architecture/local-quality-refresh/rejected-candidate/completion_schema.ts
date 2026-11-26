import { NEXT_REQUIREMENT_SCHEMA } from './goal_reconciliation';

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

/** Local generation shapes only. The unchanged flat schema stays provider-facing;
 * parsing, source checks and Rust still decide whether an assessment is valid. */
export function localCompletionSchema(nativeObserved: boolean): Record<string, unknown> {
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
      quote,
      // Local grammar engines may not enforce numeric min/max for floating
      // values. Enumerate unit scores for generation; host validation and the
      // provider-facing contract still accept any finite score in [0,1].
      confidence: { type: 'number', enum: Array.from({ length: 101 }, (_, index) => index / 100) },
      evidence: { type: 'array', enum: citations },
      explanation: COMPLETION_DECISION_SCHEMA.properties.explanation,
      next_requirement: next,
    },
    required: [...COMPLETION_DECISION_SCHEMA.required], additionalProperties: false,
  });
  const branches = [
    branch('complete', { type: 'string', minLength: 1 }, { type: 'null' }),
    branch('pending', { type: ['string', 'null'] }, { anyOf: [{ $ref: '#/$defs/action' }, { $ref: '#/$defs/observation' }] }),
    branch('uncertain', { type: ['string', 'null'] }, { anyOf: [{ type: 'null' }, { $ref: '#/$defs/observation' }] }),
  ];
  if (nativeObserved) branches.push(branch('complete', { type: 'null' }, { type: 'null' }, evidence.filter(items => items.includes('native_after'))));
  return { type: 'object', anyOf: branches, $defs: { action: requirement('action'), observation: requirement('observation') } };
}

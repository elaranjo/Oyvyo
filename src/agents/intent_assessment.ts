export const INTENT_ASSESSMENT_SCHEMA = {
  type: 'object',
  properties: {
    schema_version: { type: 'integer', const: 1 },
    objective: { type: 'string' },
    deliveries: {
      type: 'array', minItems: 1, maxItems: 16,
      items: { type: 'string', enum: ['conversation', 'read_current_page', 'search_web', 'open_source', 'browser_action'] },
    },
    required_context: {
      type: 'array', maxItems: 3,
      items: { type: 'string', enum: ['conversation_history', 'current_page', 'external_sources'] },
    },
    clarification: { type: ['string', 'null'], description: 'Null when meaningful progress can begin. Otherwise ask for the missing user decision needed for the first step.' },
  },
  required: ['schema_version', 'objective', 'deliveries', 'required_context', 'clarification'],
  additionalProperties: false,
} as const;

export const FOLLOWUP_INTENT_SCHEMA = {
  ...INTENT_ASSESSMENT_SCHEMA,
  properties: { ...INTENT_ASSESSMENT_SCHEMA.properties, continues_pending_request: { type: 'boolean' } },
  required: [...INTENT_ASSESSMENT_SCHEMA.required, 'continues_pending_request'],
} as const;

export type IntentDelivery = 'conversation' | 'read_current_page' | 'search_web' | 'open_source' | 'browser_action';
export type IntentContext = 'conversation_history' | 'current_page' | 'external_sources';

export interface IntentAssessment {
  schema_version: 1;
  objective: string;
  deliveries: IntentDelivery[];
  required_context: IntentContext[];
  clarification: string | null;
  continues_pending_request?: boolean;
}

const MAX_OBJECTIVE_BYTES = 16 * 1024;
const MAX_CLARIFICATION_BYTES = 2 * 1024;

/** Parse a model proposal without allowing it to rewrite the user objective or grant authority. */
export function parseIntentAssessment(response: string, expectedObjective: string, pending = false): IntentAssessment {
  let value: unknown;
  try { value = JSON.parse(response); }
  catch { throw new Error('invalid_intent_assessment_json'); }

  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid_intent_assessment');
  const record = value as Record<string, unknown>;
  const keys = ['schema_version', 'objective', 'deliveries', 'required_context', 'clarification'];
  if (pending) {
    keys.push('continues_pending_request');
    if (typeof record.continues_pending_request !== 'boolean') throw new Error('invalid_intent_assessment');
  }
  if (Object.keys(record).length !== keys.length || keys.some(key => !Object.hasOwn(record, key)) ||
      record.schema_version !== 1 || record.objective !== expectedObjective || typeof record.objective !== 'string' ||
      !record.objective.trim() || Buffer.byteLength(record.objective, 'utf8') > MAX_OBJECTIVE_BYTES || record.objective.includes('\0') ||
      !Array.isArray(record.deliveries) || record.deliveries.length < 1 || record.deliveries.length > 16 ||
      !record.deliveries.every((item): item is IntentDelivery =>
        ['conversation', 'read_current_page', 'search_web', 'open_source', 'browser_action'].includes(item as string)) ||
      !Array.isArray(record.required_context) || record.required_context.length > 3 ||
      !record.required_context.every((item): item is IntentContext =>
        ['conversation_history', 'current_page', 'external_sources'].includes(item as string)) ||
      new Set(record.required_context).size !== record.required_context.length ||
      (record.clarification !== null && (typeof record.clarification !== 'string' || !record.clarification.trim() ||
        Buffer.byteLength(record.clarification, 'utf8') > MAX_CLARIFICATION_BYTES || record.clarification.includes('\0')))) {
    throw new Error('invalid_intent_assessment');
  }
  // Deliveries are ordered steps. Two documents can require two reads in one task.
  const context = new Set(record.required_context as IntentContext[]);
  const supported = (record.deliveries as IntentDelivery[]).every(delivery => {
    switch (delivery) {
      case 'conversation': return true;
      case 'read_current_page': return context.has('current_page') ||
        (context.has('external_sources') && (record.deliveries as IntentDelivery[]).includes('open_source'));
      case 'search_web': return context.has('external_sources');
      case 'open_source': return context.has('current_page') || context.has('external_sources');
      case 'browser_action': return context.has('current_page') || context.has('external_sources');
    }
  });
  if (!supported) throw new Error('intent_context_does_not_support_delivery');

  // A context is a request for evidence, not a permission. Do not let a
  // conversation-only assessment pull in the current page or external sources.
  const used = (item: IntentContext): boolean => {
    switch (item) {
      case 'conversation_history': return true;
      case 'current_page': return (record.deliveries as IntentDelivery[]).some(delivery =>
        delivery === 'read_current_page' || delivery === 'open_source' || delivery === 'search_web' || delivery === 'browser_action');
      case 'external_sources': return (record.deliveries as IntentDelivery[]).some(delivery =>
        delivery === 'search_web' || delivery === 'open_source' || delivery === 'browser_action');
    }
  };
  if (!(record.required_context as IntentContext[]).every(used)) {
    throw new Error('intent_context_does_not_support_delivery');
  }
  return record as unknown as IntentAssessment;
}

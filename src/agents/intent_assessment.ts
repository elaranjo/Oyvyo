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

export const INTENT_TRIAGE_SCHEMA = {
  type: 'object',
  properties: { kind: { type: 'string', enum: ['conversation', 'browser_task'] } },
  required: ['kind'],
  additionalProperties: false,
} as const;

/** Coarse triage is deliberately unable to choose a destination or authorize an action. */
export function parseIntentTriage(response: string): 'conversation' | 'browser_task' {
  try {
    const value: unknown = JSON.parse(response);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      if (Object.keys(record).length === 1 && (record.kind === 'conversation' || record.kind === 'browser_task')) {
        return record.kind;
      }
      // Compatibility for strict provider adapters that return the older
      // intent shape in tests or during schema negotiation. Only the exact
      // no-page conversation shape can short-circuit observation.
      if (Array.isArray(record.deliveries) && record.deliveries.length === 1 && record.deliveries[0] === 'conversation' &&
          Array.isArray(record.required_context) && record.required_context.length === 0) return 'conversation';
    }
  } catch { /* Ambiguous or malformed triage takes the page-aware path. */ }
  return 'browser_task';
}

function normalizeIntentText(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

/** High-confidence action phrasing must not be turned into a plain chat answer
 * by a single mistaken provider triage/classification response. This only
 * selects the browser-task route; it does not choose a destination or grant
 * permission. */
export function hasExplicitBrowserActionRequest(value: string): boolean {
  const text = normalizeIntentText(value);
  const portuguese = '(?:pesquise|pesquisar|procure|procurar|busque|buscar|navegue|navegar|abra|abrir|acesse|acessar|clique|clicar|preencha|preencher|digite|digitar|selecione|selecionar|leia|ler|resuma|resumir|consulte|consultar|reserve|reservar|compre|comprar|envie|enviar|poste|postar|submeta|submeter|pesquisa|busca|faca a pesquisa|faca a busca)';
  const english = '(?:search(?: for)?|find|open|visit|navigate(?: to)?|go to|click|fill|type|select|read|summarize|book|buy|send|post|submit)';
  const spanish = '(?:busca|busque|investiga|investigue|abre|abrir|accede|acceder|navega|navegue|haz la busqueda|realiza la busqueda|rellena|escribe|selecciona|lee|resume|reserva|compra|envia)';
  const directlyNegated = new RegExp(`^(?:por favor[, ]*)?(?:nao\\s+(?:(?:quero|preciso|gostaria|necessito)\\s+que\\s+(?:voce\\s+)?)?${portuguese}|(?:please\\s+)?(?:do not|don't|never)\\s+${english}|(?:no|nunca)\\s+${spanish})\\b`).test(text) ||
    new RegExp(`\\b(?:i do not|i don't)\\s+want you to\\s+${english}\\b`).test(text) ||
    new RegExp(`\\b(?:nao|não)\\s+(?:quero|preciso|gostaria|necessito)\\s+que\\s+(?:voce\\s+)?${portuguese}\\b`).test(text) ||
    new RegExp(`\\b(?:no quiero|no necesito)\\s+que\\s+(?:tu\\s+)?${spanish}\\b`).test(text);
  if (directlyNegated) return false;
  const explicitPageUse = /^(?:use|utilize|consulte|leia|veja|inspect|check|read|look at)\s+(?:(?:a|the|esta|essa)\s+)?(?:pagina|page)\b/.test(text) ||
    /^(?:what (?:does|is on)|o que (?:diz|tem|aparece em))\s+(?:(?:this|the|current|active)\s+|(?:esta|a|na|nessa|nesta)\s+)?(?:pagina|page)\b/.test(text) ||
    /^o que (?:a|o|esta|este|essa|esse|na|no|nesta|neste|nessa|nesse)\s+(?:pagina|aba|site)(?:\s+(?:atual|aberto|aberta|current|open))?\s+(?:diz|tem|mostra|exibe|informa|apresenta|contem|aparece)\b/.test(text);
  const explicitCurrentPageReference = /\b(?:nesta|nessa|desta|dessa)\s+(?:pagina|aba|site)\b|\b(?:na|no)\s+(?:pagina|aba|site)\s+atual\b|\b(?:pagina|aba|site)\s+(?:atual|aberta?|open|current)\b|\b(?:this|that|current|open)\s+(?:page|tab|site)\b/.test(text);
  if (explicitPageUse || explicitCurrentPageReference) return true;
  return new RegExp(`^(?:por favor[, ]*)?${portuguese}\\b`).test(text) ||
    new RegExp(`\\b(?:preciso|quero|gostaria|necessito)\\s+que\\s+(?:voce\\s+)?${portuguese}\\b`).test(text) ||
    new RegExp(`^(?:(?:i need|i want) you to|please|go ahead and)\\s+${english}\\b`).test(text) ||
    new RegExp(`^${english}\\b`).test(text) ||
    new RegExp(`^(?:por favor[, ]*)?${spanish}\\b`).test(text) ||
    new RegExp(`\\b(?:necesito|quiero)\\s+que\\s+(?:tu\\s+)?${spanish}\\b`).test(text);
}

function isAffirmativeTaskStart(value: string): boolean {
  const text = normalizeIntentText(value);
  return /^(?:sim\b|isso\b|pode\s+(?:comecar|iniciar|seguir|prosseguir)\b|(?:usar|use)\s+(?:o\s+)?padrao\b|pode\s+comecar\b|comece\b|inicie\b|continue\b|yes\b|yeah\b|go ahead\b|start\b|proceed\b|use\s+(?:the\s+)?defaults?\b|that works\b|vale\b|adelante\b)/.test(text);
}

/** A high-confidence route override, still bounded to explicit browser requests
 * or a clear start signal for an already classified browser clarification. */
export function resolveIntentTriage(
  modelRoute: 'conversation' | 'browser_task',
  latestRequest: string,
  pendingObjective?: string,
): 'conversation' | 'browser_task' {
  if (hasExplicitBrowserActionRequest(latestRequest) ||
      Boolean(pendingObjective && hasExplicitBrowserActionRequest(pendingObjective) && isAffirmativeTaskStart(latestRequest))) {
    return 'browser_task';
  }
  return modelRoute;
}

/** Preserve a pending browser task if the user clearly authorizes it and the
 * follow-up classifier mistakenly returns conversation-only. */
export function restorePendingBrowserTaskIntent<T extends IntentAssessment>(
  assessment: T,
  latestRequest: string,
  pendingObjective?: string,
): T {
  const continuation = Boolean(pendingObjective && hasExplicitBrowserActionRequest(pendingObjective) &&
    isAffirmativeTaskStart(latestRequest));
  const explicitRequest = hasExplicitBrowserActionRequest(latestRequest);
  if (!continuation && !explicitRequest) return assessment;
  if (continuation && assessment.continues_pending_request === false) assessment.continues_pending_request = true;
  if (assessment.deliveries.every(delivery => delivery === 'conversation')) {
    assessment.deliveries = ['browser_action'];
    const context = new Set<IntentContext>(assessment.required_context);
    context.add('current_page');
    assessment.required_context = [...context];
    assessment.clarification = null;
  }
  return assessment;
}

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

/** Sources are assigned by the host to actual answers in this conversation. */
export interface ConversationSource { url: string; title: string; }
export function readingSourceIdsSchema(sources: ConversationSource[]) {
  return {
    type: 'array', maxItems: sources.length,
    items: { type: 'integer', enum: sources.map((_, index) => index + 1) },
    description: 'Identify every previously observed document whose contents the user wants inspected again, in requested order. Use [] for recall from chat alone, a visit without reading, or a request about the current page without a historical reference.',
  };
}

export function selectReadingSources(ids: unknown, sources: ConversationSource[]): ConversationSource[] {
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length ||
      ids.some(id => !Number.isSafeInteger(id) || id < 1 || id > sources.length)) throw new Error('invalid_intent_assessment');
  return ids.map(id => sources[id - 1]);
}

export interface InitialWebSearch { query: string; engine: string | null; }

export function intentSchemaForSources(pending: boolean, sources: ConversationSource[], withSearch = false) {
  const intent = pending ? FOLLOWUP_INTENT_SCHEMA : INTENT_ASSESSMENT_SCHEMA;
  const base = withSearch ? { ...intent, properties: { ...intent.properties, reading_scope: {
    type: 'string', enum: ['whole_source', 'selected_information', 'none'],
    description: 'Use whole_source for a synthesis of an article or document as a whole, including an explicit exhaustive reading. Use selected_information for a question about specific material, none when no source text is needed.',
  }, first_search: {
    description: 'If the first delivery is an external web search and the query can be formed from the request and conversation alone, supply the search terms and the explicitly requested search engine name (null for the browser default). Later actions and result positions are not search terms. Use null if another step must happen first or the user specifically requests interacting with the current page.',
    anyOf: [{ type: 'null' }, { type: 'object', properties: { query: { type: 'string', minLength: 1 },
      engine: { type: ['string', 'null'] } }, required: ['query', 'engine'], additionalProperties: false }],
  } }, required: [...intent.required, 'first_search', 'reading_scope'] } : intent;
  if (!sources.length) return base;
  return { ...base, properties: { ...base.properties,
    reading_source_ids: readingSourceIdsSchema(sources),
    opening_source_id: { type: ['integer', 'null'], enum: [null, ...sources.map((_, i) => i + 1)],
      description: 'If the first requested delivery is a visit to one of the selected reading sources, identify it. Otherwise null.',
    } }, required: [...base.required, 'reading_source_ids', 'opening_source_id'] };
}

export function resolveIntentSource(response: string, objective: string, pending: boolean, sources: ConversationSource[], currentUrl: string, withSearch = false) {
  let parsed: any;
  try { parsed = JSON.parse(response); }
  catch { throw new Error('invalid_intent_assessment_json'); }
  let search: InitialWebSearch | undefined;
  let wholeSource = false;
  if (withSearch) {
    const proposed = parsed?.first_search;
    if (proposed !== null) {
      if (!proposed || typeof proposed.query !== 'string' || !proposed.query.trim() ||
          (proposed.engine !== null && (typeof proposed.engine !== 'string' || !proposed.engine.trim()))) {
        throw new Error('invalid_intent_assessment');
      }
      if (parsed.deliveries?.[0] === 'search_web' && !parsed.clarification) search = { query: proposed.query.trim(), engine: proposed.engine };
    }
    wholeSource = parsed.reading_scope === 'whole_source';
    if (parsed.reading_scope !== undefined && !['whole_source', 'selected_information', 'none'].includes(parsed.reading_scope)) throw new Error('invalid_intent_assessment');
    delete parsed.reading_scope;
    delete parsed.first_search;
  }
  if (!sources.length) return { intent: parseIntentAssessment(JSON.stringify(parsed), objective, pending), readingSources: [], openingSource: undefined, search, wholeSource };

  const ids = parsed?.reading_source_ids;
  const readingSources = selectReadingSources(ids, sources);
  const opening = parsed.opening_source_id;
  if (opening !== null && !ids.includes(opening)) throw new Error('invalid_intent_assessment');
  delete parsed.opening_source_id;
  delete parsed.reading_source_ids;
  if (readingSources.length && Array.isArray(parsed.deliveries) && Array.isArray(parsed.required_context)) {
    if (!parsed.deliveries.includes('read_current_page')) parsed.deliveries.push('read_current_page');
    const needsVisit = readingSources.some(source => source.url !== currentUrl);
    if (needsVisit && !parsed.deliveries.includes('open_source')) {
      parsed.deliveries.splice(parsed.deliveries.indexOf('read_current_page'), 0, 'open_source');
    }
    const context = new Set(parsed.required_context);
    if (needsVisit && opening !== null && parsed.deliveries[0] === 'open_source') context.delete('current_page');
    context.add(needsVisit ? 'external_sources' : 'current_page');
    context.add('conversation_history');
    parsed.required_context = [...context];
  }
  return { intent: parseIntentAssessment(JSON.stringify(parsed), objective, pending), readingSources, search, wholeSource, openingSource: opening === null ? undefined : sources[opening - 1] };
}

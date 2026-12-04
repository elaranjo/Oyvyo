import { describe, expect, it } from 'vitest';
import { INTENT_ASSESSMENT_SCHEMA, INTENT_TRIAGE_SCHEMA, parseIntentAssessment, parseIntentTriage, resolveIntentSource,
  hasExplicitBrowserActionRequest, resolveIntentTriage, restorePendingBrowserTaskIntent } from '../agents/intent_assessment';

function wire(objective: string, deliveries: string[], required_context: string[], clarification: string | null = null): string {
  return JSON.stringify({ schema_version: 1, objective, deliveries, required_context, clarification });
}

describe('typed user intent assessment', () => {
  it('keeps triage coarse and sends uncertain responses to page-aware routing', () => {
    expect(parseIntentTriage('{"kind":"conversation"}')).toBe('conversation');
    expect(parseIntentTriage('{"kind":"browser_task"}')).toBe('browser_task');
    expect(parseIntentTriage('{"kind":"other"}')).toBe('browser_task');
    expect(parseIntentTriage('{"kind":"conversation","destination":"google"}')).toBe('browser_task');
    expect(INTENT_TRIAGE_SCHEMA.additionalProperties).toBe(false);
    expect(Object.keys(INTENT_TRIAGE_SCHEMA.properties)).toEqual(['kind']);
  });

  it('does not let a mistaken conversation triage suppress a clearly requested browser action', () => {
    const request = 'Preciso que pesquise por voos partindo de São Paulo com destino a Maceió.';
    expect(hasExplicitBrowserActionRequest(request)).toBe(true);
    expect(resolveIntentTriage('conversation', request)).toBe('browser_task');
    expect(hasExplicitBrowserActionRequest('EU QUERO QUE NAVEGUE NA PÁGINA E FAÇA A PESQUISA')).toBe(true);
    expect(hasExplicitBrowserActionRequest('Please search for flights from São Paulo to Maceió.')).toBe(true);
    expect(hasExplicitBrowserActionRequest('Use a página atualmente aberta e informe os preços exibidos.')).toBe(true);
    expect(hasExplicitBrowserActionRequest('What does this page say about the warranty?')).toBe(true);
    expect(hasExplicitBrowserActionRequest('O que a página diz sobre fotossíntese?')).toBe(true);
    expect(hasExplicitBrowserActionRequest('O que o site aberto informa sobre a reserva?')).toBe(true);
    expect(hasExplicitBrowserActionRequest('A que horas o observatório abre nesta página?')).toBe(true);
    expect(hasExplicitBrowserActionRequest('Summarize the article on the current page.')).toBe(true);
    expect(hasExplicitBrowserActionRequest('O que significa a palavra página?')).toBe(false);
    expect(hasExplicitBrowserActionRequest('O que significa a página que citei ontem?')).toBe(false);
  });

  it('does not treat a directly negated browser directive as a request to inspect the page', () => {
    for (const request of ['Não quero que você abra o Google.', 'Não pesquise no Google.', "I don't want you to search the web.", "Don't open the current page."]) {
      expect(hasExplicitBrowserActionRequest(request), request).toBe(false);
      expect(resolveIntentTriage('conversation', request), request).toBe('conversation');
    }
  });

  it('keeps status and capability questions conversational', () => {
    expect(hasExplicitBrowserActionRequest('Por que você acha que precisa abrir o Google?')).toBe(false);
    expect(resolveIntentTriage('conversation', 'Você consegue pesquisar na web?')).toBe('conversation');
    expect(resolveIntentTriage('conversation', 'Como faço para pesquisar voos no Google?')).toBe('conversation');
  });

  it('restores a pending browser task when the user authorizes the default option', () => {
    const pendingObjective = 'Preciso que pesquise por voos de São Paulo para Maceió.';
    const followup = parseIntentAssessment(JSON.stringify({ schema_version: 1, objective: 'usar padrão, pode começar',
      deliveries: ['conversation'], required_context: [], clarification: null, continues_pending_request: false }),
    'usar padrão, pode começar', true);
    const restored = restorePendingBrowserTaskIntent(followup, 'usar padrão, pode começar', pendingObjective);
    expect(restored.continues_pending_request).toBe(true);
    expect(restored.deliveries).toEqual(['browser_action']);
    expect(restored.required_context).toEqual(['current_page']);
    expect(restored.clarification).toBeNull();
  });

  it('keeps conversation independent from page context', () => {
    const parsed = parseIntentAssessment(wire('Explique APIs em uma frase.', ['conversation'], [], null), 'Explique APIs em uma frase.');
    expect(parsed.deliveries).toEqual(['conversation']);
    expect(parsed.required_context).toEqual([]);
    expect(INTENT_ASSESSMENT_SCHEMA.additionalProperties).toBe(false);
  });

  it('requires current-page context for reading and external context for research', () => {
    expect(() => parseIntentAssessment(wire('O que diz esta página?', ['read_current_page'], [], null), 'O que diz esta página?'))
      .toThrow('intent_context_does_not_support_delivery');
    expect(parseIntentAssessment(wire('Pesquise sobre o tema.', ['search_web'], ['external_sources']), 'Pesquise sobre o tema.')
      .deliveries).toEqual(['search_web']);
  });

  it('rejects context unrelated to any requested delivery', () => {
    expect(() => parseIntentAssessment(
      wire('Explique o que é uma API.', ['conversation'], ['current_page']),
      'Explique o que é uma API.',
    )).toThrow('intent_context_does_not_support_delivery');
    expect(() => parseIntentAssessment(
      wire('Leia esta página.', ['read_current_page'], ['current_page', 'external_sources']),
      'Leia esta página.',
    )).toThrow('intent_context_does_not_support_delivery');
  });

  it('allows search, source opening, and later reading from a blank new tab', () => {
    const parsed = parseIntentAssessment(wire('Pesquise uma resposta no Google, abra uma fonte, leia e faça um resumo.',
      ['search_web', 'open_source', 'read_current_page'], ['external_sources']),
    'Pesquise uma resposta no Google, abra uma fonte, leia e faça um resumo.');
    expect(parsed.deliveries).toEqual(['search_web', 'open_source', 'read_current_page']);
    expect(() => parseIntentAssessment(wire('Leia a página atual.', ['read_current_page'], ['external_sources']), 'Leia a página atual.'))
      .toThrow('intent_context_does_not_support_delivery');
  });

  it('preserves every stage of a mixed request in its original order', () => {
    const parsed = parseIntentAssessment(wire('Pesquise, abra uma fonte e resuma.',
      ['search_web', 'open_source', 'read_current_page', 'conversation'], ['external_sources', 'current_page']),
    'Pesquise, abra uma fonte e resuma.');
    expect(parsed.deliveries).toEqual(['search_web', 'open_source', 'read_current_page', 'conversation']);
  });

  it('preserves repeated reads when a later destination is chosen from the current page', () => {
    const goal = 'Compare esta página com a página referenciada.';
    const steps = ['read_current_page', 'open_source', 'read_current_page'];
    expect(parseIntentAssessment(wire(goal, steps, ['current_page']), goal).deliveries).toEqual(steps);
  });

  it('keeps ambiguous work behind an explicit clarification', () => {
    const parsed = parseIntentAssessment(wire('Encontre uma opção boa.', ['search_web'], ['external_sources'], 'Que tipo de opção devo procurar?'),
      'Encontre uma opção boa.');
    expect(parsed.clarification).toBe('Que tipo de opção devo procurar?');
  });

  it('rejects rewritten objectives, unknown permission fields, and unknown deliveries', () => {
    expect(() => parseIntentAssessment(wire('Uma paráfrase.', ['conversation'], []), 'Explique APIs.'))
      .toThrow('invalid_intent_assessment');
    const authority = JSON.parse(wire('Abra a aba.', ['browser_action'], ['current_page']));
    authority.permissions = 'allow_all';
    expect(() => parseIntentAssessment(JSON.stringify(authority), 'Abra a aba.')).toThrow('invalid_intent_assessment');
    expect(() => parseIntentAssessment(wire('Faça isso.', ['unknown'], []), 'Faça isso.')).toThrow('invalid_intent_assessment');
  });

  it('rejects malformed JSON, duplicate context, and blank clarification', () => {
    expect(() => parseIntentAssessment('{', 'Oi')).toThrow('invalid_intent_assessment_json');
    expect(() => resolveIntentSource('{', 'Oi', false, [], 'https://example.test/')).toThrow('invalid_intent_assessment_json');
    expect(() => parseIntentAssessment(wire('Leia.', ['read_current_page'], ['current_page', 'current_page']), 'Leia.'))
      .toThrow('invalid_intent_assessment');
    expect(() => parseIntentAssessment(wire('Escolha.', ['conversation'], [], '  '), 'Escolha.'))
      .toThrow('invalid_intent_assessment');
  });
});

describe('scope of a document selected from this conversation', () => {
  const sources = [{ title: 'Caderno de campo', url: 'https://example.test/colecao' }];
  const prompt = 'Confira a autoria do documento anterior.';
  const selected = (id: number | null) => JSON.stringify({ ...JSON.parse(wire(prompt, ['read_current_page'], ['current_page'])),
    reading_source_ids: id === null ? [] : [id], opening_source_id: id });
  it('requires opening a different document before reading and preserves the original request', () => {
    const { intent, readingSources } = resolveIntentSource(selected(1), prompt, false, sources, 'https://example.test/outro');
    expect(readingSources).toEqual(sources);
    expect(intent).toMatchObject({ objective: prompt, deliveries: ['open_source', 'read_current_page'],
      required_context: ['external_sources', 'conversation_history'] });
  });
  it('reads in place when already at the source or when the user means the current page', () => {
    expect(resolveIntentSource(selected(1), prompt, false, sources, sources[0].url).intent.deliveries).toEqual(['read_current_page']);
    expect(resolveIntentSource(selected(null), prompt, false, sources, 'https://example.test/outro').intent.deliveries).toEqual(['read_current_page']);
  });
  it('rejects references that do not belong to the conversation', () => {
    expect(() => resolveIntentSource(selected(2), prompt, false, sources, sources[0].url)).toThrow('invalid_intent_assessment');
  });
});

it('keeps every selected document in a mixed plan, independent of the first delivery', () => {
  const sources = [
    { title: 'Diário', url: 'https://example.test/caderno?v=1' },
    { title: 'Diário', url: 'https://example.test/caderno?v=2' },
  ];
  const prompt = 'Confirme o estado atual, consulte as duas edições e depois retorne ao catálogo.';
  const steps = ['browser_action', 'open_source', 'read_current_page', 'open_source', 'read_current_page', 'open_source'];
  const proposal = { ...JSON.parse(wire(prompt, steps, ['current_page', 'external_sources'])),
    reading_source_ids: [2, 1], opening_source_id: null };
  const { intent, readingSources, openingSource } = resolveIntentSource(JSON.stringify(proposal), prompt, false, sources, 'https://example.test/');
  expect(intent.deliveries).toEqual(steps);
  expect(intent.required_context).toContain('current_page');
  expect(readingSources).toEqual([sources[1], sources[0]]);
  expect(openingSource).toBeUndefined();
  expect(() => resolveIntentSource(JSON.stringify({ ...proposal, reading_source_ids: [2, 2] }), prompt, false, sources, sources[0].url)).toThrow();
});

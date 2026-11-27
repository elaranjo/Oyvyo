import { describe, expect, it } from 'vitest';
import { INTENT_ASSESSMENT_SCHEMA, parseIntentAssessment } from '../agents/intent_assessment';

function wire(objective: string, deliveries: string[], required_context: string[], clarification: string | null = null): string {
  return JSON.stringify({ schema_version: 1, objective, deliveries, required_context, clarification });
}

describe('typed user intent assessment', () => {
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
    expect(() => parseIntentAssessment(wire('Leia.', ['read_current_page'], ['current_page', 'current_page']), 'Leia.'))
      .toThrow('invalid_intent_assessment');
    expect(() => parseIntentAssessment(wire('Escolha.', ['conversation'], [], '  '), 'Escolha.'))
      .toThrow('invalid_intent_assessment');
  });
});

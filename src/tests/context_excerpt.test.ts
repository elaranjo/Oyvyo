import { describe, expect, it } from 'vitest';
import { contextualExcerpt } from '../core/context_excerpt';
import { pageStructureEvidence, validatePageStructure } from '../core/agent_page_structure';
import { structureSnapshot } from './fixtures/page_structure_fixture';
import { sanitizeAgentEvidence } from '../security/agent_context_privacy';

const table = ['Categoria Valor Limite', ...Array.from({ length: 60 }, (_, index) => `Item ${index} detalhes públicos repetidos valor comum`), 'Modelo Zeta taxa Cobalto 37 unidades', 'Outra faixa 12 unidades'].join('\n');
describe('Sanitized contextual structure excerpts', () => {
  it('preserves exact short evidence regardless of the query', () => {
    const text = 'Categoria\tValor\nCobalto\t37\nAção 😀';
    expect(contextualExcerpt(text, 'Cobalto', 600)).toBe(text);
  });
  it('retrieves a complete late table row and retains its header within the byte budget', () => {
    expect(table.indexOf('Modelo Zeta')).toBeGreaterThan(600);
    const result = contextualExcerpt(table, 'Modelo Zeta taxa Cobalto', 600);
    expect(result).toContain('Categoria Valor Limite');
    expect(result).toContain('Modelo Zeta taxa Cobalto 37 unidades');
    expect(Buffer.byteLength(result)).toBeLessThanOrEqual(600);
  });
  it('supports different queries over the same source without inventing a match', () => {
    const source = table + '\nEsmeralda confirmação aprovada 91.';
    expect(contextualExcerpt(source, 'Esmeralda confirmação', 600)).toContain('Esmeralda confirmação aprovada 91');
    const absent = contextualExcerpt(source, 'Inexistente desconhecido', 600);
    expect(absent).not.toContain('Inexistente');
    expect(source.startsWith(absent)).toBe(true);
  });
  it('normalizes accents for selection while keeping the original quoted text', () => {
    const source = 'Contexto geral. '.repeat(100) + '\nAvaliação rápida: ação confirmada, 37.';
    expect(contextualExcerpt(source, 'avaliacao acao confirmada', 600)).toContain('Avaliação rápida: ação confirmada, 37.');
  });
  it.each([0, 1, 63, 64, 127, 600])('keeps UTF-8 and surrogate pairs valid for budget %s', budget => {
    const source = '😀漢 '.repeat(300) + '\nCobalto 😀 confirmação 37';
    const value = contextualExcerpt(source, 'Cobalto confirmação', budget);
    expect(Buffer.byteLength(value)).toBeLessThanOrEqual(budget);
    expect(Buffer.from(value).toString()).toBe(value);
    expect(value).not.toMatch(/[\uD800-\uDBFF]$|^[\uDC00-\uDFFF]/);
  });
  it.each([-1, NaN, Infinity, 1.5])('rejects an invalid byte budget %s', budget => {
    expect(() => contextualExcerpt(table, 'Cobalto', budget)).toThrow('Invalid excerpt budget');
  });
  it.each(['lines', 'unbroken-line'])('finds a public fact after 16000 captured units in %s', layout => {
    const prefix = layout === 'lines' ? 'Public unrelated context.\n'.repeat(1400) : 'Public unrelated context. '.repeat(1400);
    const source = prefix + (layout === 'lines' ? '\n' : '') + 'Cobalto quota: 37 café 🦜.';
    expect(source.indexOf('Cobalto quota')).toBeGreaterThan(16000);
    const result = contextualExcerpt(source, 'Cobalto quota', 80);
    expect(result).toContain('Cobalto quota: 37 café 🦜.');
    expect(Buffer.byteLength(result)).toBeLessThanOrEqual(80);
    expect(Buffer.from(result).toString()).toBe(result);
  });
  it('does not manufacture matches when scanning an entire long source', () => {
    const source = 'Public generic context.\n'.repeat(1800) + 'Árvore pública 🦜.';
    const result = contextualExcerpt(source, 'MissingCobaltFact', 600);
    expect(source.startsWith(result)).toBe(true);
    expect(result).not.toContain('MissingCobaltFact');
    expect(Buffer.byteLength(result)).toBeLessThanOrEqual(600);
  });
  it('projects late table evidence instead of cutting it before task ranking', () => {
    const snapshot = structureSnapshot('Public table'); snapshot.contentBlocks[0].text = table;
    const value = pageStructureEvidence(snapshot, 'a'.repeat(64), 'Modelo Zeta taxa Cobalto');
    expect(value.blocks.find(block => block.kind === 'table')?.text).toContain('Modelo Zeta taxa Cobalto 37 unidades');
    expect(value.limitations).toContain('text_limit');
    validatePageStructure(value, 'a'.repeat(64));
    expect(JSON.stringify(value)).not.toContain('backendDOMNodeId');
  });
  it('keeps accented relevant blocks ahead of the group limit for an unaccented query', () => {
    const snapshot = structureSnapshot('Public index');
    const template = snapshot.contentBlocks[0];
    snapshot.contentBlocks = Array.from({ length: 15 }, (_, index) => ({ ...template, id: `block-${index}`, text: `Modelo comum: item ${index}` }));
    snapshot.contentBlocks.push({ ...template, id: 'late-relevant', text: 'Modelo Âmbar quota: 37 unidades.' });
    const result = pageStructureEvidence(snapshot, 'a'.repeat(64), 'modelo ambar');
    expect(result.blocks[0].text).toBe('Modelo Âmbar quota: 37 unidades.');
    expect(result.limitations).toContain('entries_limit');
    validatePageStructure(result, 'a'.repeat(64));
  });
  it('uses only sanitized text, including a query that names part of a protected echo', () => {
    const secret = 'PRIVATE_ECHO_' + 'sensitive_'.repeat(100);
    const snapshot = structureSnapshot('Public table'); snapshot.contentBlocks[0].text = table + '\n' + secret;
    const safe = sanitizeAgentEvidence(snapshot, [{ name: 'apiToken', value: secret }]);
    const result = pageStructureEvidence(safe, 'a'.repeat(64), 'sensitive PRIVATE ECHO Cobalto');
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain('sensitive_sensitive');
    expect(result.blocks.find(block => block.kind === 'table')?.text).toContain('37 unidades');
  });
});

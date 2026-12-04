import { describe, it, expect } from 'vitest';
import { completionQuoteSource } from '../core/verification_evidence';
import { pageStructureEvidence } from '../core/agent_page_structure';
import { selectPageContent } from '../core/agent_page_content';
import { structureSnapshot } from './fixtures/page_structure_fixture';

function fixture(text = 'Cobalto requested amount 37 café 🦜') {
  const snapshot = structureSnapshot('x'.repeat(1000) + text);
  const first = pageStructureEvidence(snapshot, 'a'.repeat(64), '', 'capture_unavailable', false, 0, 'scope');
  const read = pageStructureEvidence(snapshot, 'a'.repeat(64), '', 'capture_unavailable', false, 0, 'scope', {
    previous: first, request: { reference: first.blocks[0].reference, start_utf16: 1000, max_utf16: text.length }
  });
  const page = { ...selectPageContent('Public archive index', ''), title: 'Catalog', url: 'https://example.test', fields: [], width: 800, height: 600, scrollY: 0, scrollHeight: 600 };
  page.content.structure = read;
  return { page, first, read, text };
}
describe('Current supplied structural citation', () => {
  it('accepts a complete contiguous quote only from the current supplied read with negotiated support', () => {
    const f = fixture();
    expect(completionQuoteSource(f.page, f.text)).toBeUndefined();
    expect(completionQuoteSource(f.page, f.text.toUpperCase(), true)).toBeUndefined();
    expect(completionQuoteSource(f.page, f.text, true)).toBe('structure_read');
    expect(completionQuoteSource(f.page, 'Public archive', true)).toBe('page_text');
  });
  it.each(['metadata', 'join', 'invented', 'unrequested', 'unavailable', 'old-reference'])('rejects %s as a structural citation source', variant => {
    const f = fixture(); let quote = f.text;
    if (variant === 'metadata') quote = f.read.blocks[0].reference;
    if (variant === 'join') quote = 'index' + f.text;
    if (variant === 'invented') quote = 'Cobalto amount 99';
    if (variant === 'unrequested') f.page.content.structure = f.first;
    if (variant === 'unavailable') f.read.read = { ...f.read.read!, status: 'unavailable', result_reference: null, total_utf16: null, read_utf16: 0, reason: 'context_changed' };
    if (variant === 'old-reference') f.read.read!.result_reference = f.first.blocks[0].reference;
    expect(completionQuoteSource(f.page, quote, true)).toBeUndefined();
  });
  it('counts original Unicode characters before case normalization, matching the core bound', () => {
    const f = fixture('İA');
    expect(completionQuoteSource(f.page, 'İA', true)).toBeUndefined();
    f.page.text = 'İA';
    expect(completionQuoteSource(f.page, 'İA', true)).toBeUndefined();
  });
  it('cannot cite a suffix omitted only by escaping in the verifier summary', () => {
    const f = fixture('"'.repeat(590) + 'Tail fact');
    expect(f.read.blocks[0].text).toContain('Tail fact');
    expect(completionQuoteSource(f.page, 'Tail fact', true)).toBeUndefined();
  });
});

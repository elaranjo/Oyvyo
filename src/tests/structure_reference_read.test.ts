import { describe, expect, it } from 'vitest';
import { pageStructureEvidence, compactPageStructure, validatePageStructure } from '../core/agent_page_structure';
import { parseNextRequirement } from '../core/goal_reconciliation';
import { parseStructureRead } from '../core/structure_read';
import { structureSnapshot } from './fixtures/page_structure_fixture';
import { sanitizeAgentEvidence } from '../security/agent_context_privacy';
import { completionQuoteSource } from '../core/verification_evidence';
import { selectPageContent } from '../core/agent_page_content';
const hash = 'a'.repeat(64), context = JSON.stringify(['profile', 'tab', 1, 3, 'document', ['root']]);
const source = () => { const snapshot = structureSnapshot('Public table'); snapshot.contentBlocks[0].text = 'Common row.\n'.repeat(120) + 'Hidden-in-excerpt row: Cobalto 37 café 😀'; return snapshot; };
const project = (snapshot = source(), read?: Parameters<typeof pageStructureEvidence>[7], scope = context, epoch = 7) =>
  pageStructureEvidence(snapshot, hash, '', 'capture_unavailable', false, epoch, scope, read);
const request = (reference: string, start = 1440) => ({ reference, start_utf16: start, max_utf16: 200 });
describe('Scoped read-only structural reference lookup', () => {
  it('makes a requested structural kind discoverable beyond earlier paragraph blocks', () => {
    const snapshot = source(), table = snapshot.contentBlocks[0];
    snapshot.contentBlocks = [...Array.from({ length: 15 }, (_, index) => ({ ...table, id: `paragraph-${index}`, type: 'paragraph' as const, text: 'General public details' })), table];
    const result = pageStructureEvidence(snapshot, hash, 'table');
    expect(result.blocks[0].kind).toBe('table');
    expect((compactPageStructure(result) as any).items.some((item: any) => item.reference === result.blocks[0].reference)).toBe(true);
  });
  it('retrieves a precise later slice from fresh sanitized evidence and exposes an explicit receipt', () => {
    const before = project(); const ref = before.blocks[0].reference;
    expect(before.blocks[0].text).not.toContain('Cobalto');
    const after = project(source(), { previous: before, request: request(ref) });
    expect(after.blocks).toHaveLength(1);
    expect(after.blocks[0].text).toBe('Hidden-in-excerpt row: Cobalto 37 café 😀');
    const page = { ...selectPageContent('Public page', ''), url: 'https://example.test/', title: 'Public', fields: [], width: 800, height: 600, scrollY: 0, scrollHeight: 600 };
    page.content.structure = after;
    expect(completionQuoteSource(page, 'Cobalto 37 café', true)).toBe('structure_read');
    expect(completionQuoteSource(page, 'cobalto 37 café', true)).toBeUndefined();
    expect(after.blocks[0].reference).not.toBe(ref);
    expect(after.read).toMatchObject({ status: 'available', source_reference: ref, result_reference: after.blocks[0].reference,
      start_utf16: 1440, read_utf16: after.blocks[0].text.length, total_utf16: source().contentBlocks[0].text.length, reason: null });
    expect(after.limitations).toContain('text_limit');
    validatePageStructure(after, hash);
    const compact = compactPageStructure(after) as any;
    expect(compact.items[0].reference).toBe(after.blocks[0].reference);
    expect(compact.read).toEqual(after.read);
    expect(JSON.stringify(after)).not.toContain('backendDOMNodeId');
  });
  it.each(['profile', 'tab', 'revision', 'scope-epoch', 'document', 'root-graph'])('rejects changed %s binding without returning stale text', dimension => {
    const before = project(), tuple = JSON.parse(context); tuple[['profile','tab','revision','scope-epoch','document','root-graph'].indexOf(dimension)] = 'different';
    const after = project(source(), { previous: before, request: request(before.blocks[0].reference) }, JSON.stringify(tuple));
    expect(after.read?.reason).toBe('context_changed'); expect(after.blocks).toEqual([]);
  });
  it('rejects a changed document capture epoch even when rendered text is identical', () => {
    const before = project(); const after = project(source(), { previous: before, request: request(before.blocks[0].reference) }, context, 8);
    expect(after.read?.reason).toBe('context_changed');
  });
  it('rejects changed fragment contents instead of mapping an index to another region', () => {
    const before = project(), changed = source(); changed.contentBlocks[0].text += 'Changed';
    const after = project(changed, { previous: before, request: request(before.blocks[0].reference) });
    expect(after.read?.reason).toBe('fragment_changed'); expect(after.blocks).toEqual([]);
  });
  it('does not grant lookup from a JSON clone of an accepted-looking projection', () => {
    const before = project(); const after = project(source(), { previous: structuredClone(before), request: request(before.blocks[0].reference) });
    expect(after.read?.reason).toBe('reference_unavailable');
  });
  it('does not grant a reference from another projection even for identical page contents', () => {
    const before = project(), other = project(); const after = project(source(), { previous: before, request: request(other.blocks[0].reference) });
    expect(after.read?.reason).toBe('reference_unavailable');
  });
  it('redacts a complete echo before reading a slice that starts in its middle', () => {
    const secret = 'PRIVATE_ECHO_'.repeat(100), raw = source(); raw.contentBlocks[0].text = secret + '\nPublic amount 37';
    const safe = sanitizeAgentEvidence(raw, [{ name: 'apiToken', value: secret }]);
    const before = project(safe); const after = project(safe, { previous: before, request: request(before.blocks[0].reference, 2) });
    expect(JSON.stringify(after)).not.toContain('PRIVATE_ECHO');
    expect(after.read?.status).toBe('available');
  });
  it('rejects lookup when fresh sanitization changes the originally visible fragment', () => {
    const raw = source(); raw.contentBlocks[0].text += '\nCANARY_TOKEN';
    const before = project(raw), safe = sanitizeAgentEvidence(raw, [{ name: 'apiToken', value: 'CANARY_TOKEN' }]);
    const after = project(safe, { previous: before, request: request(before.blocks[0].reference) });
    expect(after.read?.reason).toBe('fragment_changed'); expect(JSON.stringify(after)).not.toContain('CANARY_TOKEN');
  });
  it.each([1441, 1442])('preserves Unicode for a requested slice starting at %s', start => {
    const snapshot = source(); snapshot.contentBlocks[0].text = 'x'.repeat(1440) + '😀漢'.repeat(200);
    const before = project(snapshot), after = project(snapshot, { previous: before, request: { ...request(before.blocks[0].reference, start), max_utf16: 4096 } });
    if (start === 1441) expect(after.read?.reason).toBe('range_unavailable');
    else { expect(after.read?.status).toBe('available'); expect(Buffer.byteLength(after.blocks[0].text)).toBeLessThanOrEqual(600); expect(after.blocks[0].text).not.toMatch(/[\uD800-\uDBFF]$|^[\uDC00-\uDFFF]/); }
  });
  it('reports a range outside captured evidence as unavailable, never absence of table data', () => {
    const before = project(); const after = project(source(), { previous: before, request: request(before.blocks[0].reference, 100_000) });
    expect(after.read).toMatchObject({ status: 'unavailable', reason: 'range_unavailable', total_utf16: null, read_utf16: 0 });
  });
  it('accepts only a bounded typed read on observation requirements and copies the input', () => {
    const read = request(project().blocks[0].reference); const input = { kind: 'observation', missing_delivery: 'Amount', next_step: 'Read table range', read };
    const parsed = parseNextRequirement(input, 'pending')!; read.start_utf16 = 0;
    expect(parsed.read?.start_utf16).toBe(1440);
    expect(() => parseNextRequirement({ ...input, kind: 'action' }, 'pending')).toThrow();
    expect(() => parseStructureRead({ ...read, selector: '#secret' })).toThrow();
    expect(() => parseStructureRead({ ...read, start_utf16: -1 })).toThrow();
    expect(() => parseStructureRead({ ...read, max_utf16: 4097 })).toThrow();
    expect(() => parseStructureRead({ ...read, reference: '7' })).toThrow();
  });
});

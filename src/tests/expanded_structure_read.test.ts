import { describe, expect, it } from 'vitest';
import { pageStructureEvidence, structureReadCaptureHint, validatePageStructure } from '../core/agent_page_structure';
import { sanitizeAgentEvidence } from '../security/agent_context_privacy';
import { structureSnapshot } from './fixtures/page_structure_fixture';
const hash = 'a'.repeat(64), context = 'same-profile-tab-revision-scope-document-graph';
const snapshot = (text: string, partial: boolean) => { const value = structureSnapshot('Public table'); value.contentBlocks[0].text = text; value.contentBlocks[0].textPartial = partial; return value; };
const project = (text: string, partial: boolean, read?: Parameters<typeof pageStructureEvidence>[7]) =>
  pageStructureEvidence(snapshot(text, partial), hash, '', 'capture_unavailable', false, 7, context, read);
describe('Targeted structural field expansion', () => {
  it('reads beyond the ordinary 8000-unit field only through an expanded fresh capture', () => {
    const full = 'Known public row.\n'.repeat(1500) + 'Late amount: 37.';
    const before = project(full.slice(0, 8000), true), request = { reference: before.blocks[0].reference, start_utf16: full.indexOf('Late amount'), max_utf16: 100 };
    expect(structureReadCaptureHint(before, request)).toEqual({ group: 'blocks', index: 0 });
    const after = project(full, false, { previous: before, request, expanded: true });
    expect(after.blocks[0].text).toBe('Late amount: 37.');
    expect(after.read).toMatchObject({ status: 'available', total_utf16: full.length, source_partial: false });
    const legacy = project(full, false, { previous: before, request });
    expect(legacy.read?.reason).toBe('fragment_changed');
  });
  it('declares that even an extended field can still be clipped', () => {
    const full = 'Known row.\n'.repeat(2000), before = project(full.slice(0, 8000), true);
    const after = project(full, true, { previous: before, request: { reference: before.blocks[0].reference, start_utf16: 10_000, max_utf16: 100 }, expanded: true });
    expect(after.read?.source_partial).toBe(true); expect(after.limitations).toContain('text_limit');
    const invalid = structuredClone(after); invalid.limitations = invalid.limitations.filter(item => item !== 'text_limit');
    expect(() => validatePageStructure(invalid, hash)).toThrow();
  });
  it('rejects changed previously captured content despite a longer prefix-compatible field', () => {
    const full = 'Known public row.\n'.repeat(1500), before = project(full.slice(0, 8000), true);
    const changed = 'DIFFERENT' + full.slice(9);
    const after = project(changed, false, { previous: before, request: { reference: before.blocks[0].reference, start_utf16: 9000, max_utf16: 100 }, expanded: true });
    expect(after.read?.reason).toBe('fragment_changed');
  });
  it('never extends an originally complete field solely because a later string shares its prefix', () => {
    const before = project('Complete public field.', false);
    const after = project('Complete public field. Newly appeared text.', false, { previous: before,
      request: { reference: before.blocks[0].reference, start_utf16: 23, max_utf16: 100 }, expanded: true });
    expect(after.read?.reason).toBe('fragment_changed');
  });
  it('does not derive a capture hint from a copied projection or an unexported reference', () => {
    const before = project('Known row.'.repeat(1000), true), request = { reference: before.blocks[0].reference, start_utf16: 9000, max_utf16: 100 };
    expect(structureReadCaptureHint(structuredClone(before), request)).toBeUndefined();
    expect(structureReadCaptureHint(before, { ...request, reference: request.reference.replace(/-0$/, '-99') })).toBeUndefined();
  });
  it.each([1, 2, 3, 4, 5, 6, 7])('redacts a known private prefix of %s units at a declared clipping boundary', size => {
    const secret = 'PRIVATE_TOKEN_123', raw = snapshot('Public prefix ' + secret.slice(0, size), true);
    const safe = sanitizeAgentEvidence(raw, [{ name: 'apiToken', value: secret }]);
    expect(safe.contentBlocks[0].text).toBe('Public prefix [redacted]');
    const complete = snapshot('Public prefix ' + secret.slice(0, size), false);
    expect(sanitizeAgentEvidence(complete, [{ name: 'apiToken', value: secret }]).contentBlocks[0].text).toBe(complete.contentBlocks[0].text);
  });
  it('accepts a confirmed public continuation after conservative boundary redaction inflated the old prefix', () => {
    const fields = [{ name: 'apiToken', value: 'PRIVATE_TOKEN' }], full = 'a'.repeat(7999) + 'PX';
    const beforeSafe = sanitizeAgentEvidence(snapshot(full.slice(0, 8000), true), fields);
    expect(beforeSafe.contentBlocks[0].text.length).toBeGreaterThan(full.length);
    const before = pageStructureEvidence(beforeSafe, hash, '', 'capture_unavailable', false, 7, context);
    const afterSafe = sanitizeAgentEvidence(snapshot(full, false), fields);
    const after = pageStructureEvidence(afterSafe, hash, '', 'capture_unavailable', false, 7, context,
      { previous: before, request: { reference: before.blocks[0].reference, start_utf16: 8000, max_utf16: 1 }, expanded: true });
    expect(after.blocks[0].text).toBe('X'); expect(after.read?.source_partial).toBe(false);
  });
  it('keeps an extended private echo redacted even when the old capture ended inside it', () => {
    const secret = 'PRIVATE_TOKEN_123', prefix = 'Public detail. '.repeat(500), raw = prefix + secret + '\nPublic amount 37.';
    const fields = [{ name: 'apiToken', value: secret }];
    const beforeSafe = sanitizeAgentEvidence(snapshot(prefix + secret.slice(0, 3), true), fields);
    const afterSafe = sanitizeAgentEvidence(snapshot(raw, false), fields);
    const before = pageStructureEvidence(beforeSafe, hash, '', 'capture_unavailable', false, 7, context);
    const after = pageStructureEvidence(afterSafe, hash, '', 'capture_unavailable', false, 7, context,
      { previous: before, request: { reference: before.blocks[0].reference, start_utf16: afterSafe.contentBlocks[0].text.indexOf('Public amount'), max_utf16: 100 }, expanded: true });
    expect(after.blocks[0].text).toBe('Public amount 37.'); expect(JSON.stringify(after)).not.toContain(secret);
    expect(after.read?.source_partial).toBe(false);
  });
});

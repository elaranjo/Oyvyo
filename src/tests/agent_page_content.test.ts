import { describe, it, expect } from 'vitest';
import { evidenceReadSourceKey, selectPageContent, validatePageContent } from '../core/agent_page_content';

it('keeps reread history within the current document and objective even when pages have identical text', () => {
  const textHash = selectPageContent('Same rendered text', '').content.document_sha256;
  const key = (revision: number, url: string, id?: string, hash = textHash) => evidenceReadSourceKey(revision, url, id, hash);
  const first = key(1, 'https://example.test/first', 'document-1');
  expect(key(1, 'https://example.test/first', 'document-1')).toBe(first);
  expect(key(1, 'https://example.test/second', 'document-2')).not.toBe(first);
  expect(key(1, 'https://example.test/first', 'document-2')).not.toBe(first);
  expect(key(2, 'https://example.test/first', 'document-1')).not.toBe(first);
  expect(key(1, 'https://example.test/first', 'document-1', selectPageContent('Changed text', '').content.document_sha256)).not.toBe(first);
  expect(key(1, 'https://example.test/first')).not.toBe(key(1, 'https://example.test/second'));
});
import { sanitizeAgentObservation } from '../security/agent_context_privacy';

describe('rendered text selection and evidence coverage', () => {
  it('presents selected excerpts in document order even when a later passage scores higher', () => {
    const document = 'Start indigo. ' + 'neutral '.repeat(720) + 'End indigo copper.';
    const result = selectPageContent(document, 'indigo copper', {}, false, 0, 1500);
    expect(result.text).toMatch(/Start indigo[\s\S]+End indigo copper/);
    expect(Buffer.byteLength(result.text)).toBeLessThanOrEqual(1500);
  });
  it('accepts a captured viewport only inside a consistent observation window', () => {
    const { content, text } = selectPageContent('Public text', '');
    const window = { schema_version: 1, document_id: 'a'.repeat(32), document_graph_sha256: 'b'.repeat(64), capture_epoch: 1, status: 'consistent', reason: null, attempts: 1, target_count: 0 } as const;
    const viewport = { offset_y: 600, height: 700, document_height: 4800 };
    expect(() => validatePageContent({ ...content, window, viewport }, text)).not.toThrow();
    expect(() => validatePageContent({ ...content, viewport }, text)).toThrow();
    expect(() => validatePageContent({ ...content, window, viewport: { ...viewport, offset_y: -1 } }, text)).toThrow();
  });
  it('rejects incomplete or malformed scoped native tab inventories', () => {
    const result = selectPageContent('Public', '');
    const window = { schema_version: 1, document_id: 'a'.repeat(32), document_graph_sha256: 'b'.repeat(64), capture_epoch: 1, status: 'consistent', reason: null, attempts: 1, target_count: 0 } as const;
    const content = { ...result.content, window, native_tabs_baseline: { tab_ids: ['source', 'target'], active_tab_id: 'source' } };
    expect(() => validatePageContent(content, result.text)).not.toThrow();
    for (const baseline of [null, [], { tab_ids: ['source', 'source'], active_tab_id: 'source' }, { tab_ids: ['target'], active_tab_id: 'source' }, { tab_ids: ['source'], active_tab_id: 'source', authority: true }, { tab_ids: Array.from({ length: 129 }, (_, i) => String(i)), active_tab_id: '0' }]) {
      expect(() => validatePageContent({ ...content, native_tabs_baseline: baseline } as any, result.text)).toThrow();
    }
    expect(() => validatePageContent({ ...content, window: undefined } as any, result.text)).toThrow();
  });
  it('validates a bounded zoom baseline only inside a consistent capture', () => {
    const result = selectPageContent('Public', '');
    const window = { schema_version: 1, document_id: 'a'.repeat(32), document_graph_sha256: 'b'.repeat(64), capture_epoch: 1, status: 'consistent', reason: null, attempts: 1, target_count: 0 } as const;
    const content = { ...result.content, window, native_zoom_baseline: { factor: 1.25, default_factor: 1 } };
    expect(() => validatePageContent(content, result.text)).not.toThrow();
    for (const baseline of [null, [1, 1], { factor: 9, default_factor: 1 }, { factor: 1, default_factor: 1, authority: true }]) {
      expect(() => validatePageContent({ ...content, native_zoom_baseline: baseline } as any, result.text)).toThrow();
    }
    expect(() => validatePageContent({ ...content, window: undefined } as any, result.text)).toThrow();
  });
  it('finds task evidence past the old 16000 character prefix within the byte budget', () => {
    const text = 'Unrelated navigation and advertising. '.repeat(1800) + '\nCobalto calibration: confirmed threshold is 37.\n';
    const result = selectPageContent(text, 'Find the Cobalto calibration threshold');
    expect(result.text).toContain('confirmed threshold is 37');
    expect(Buffer.byteLength(result.text)).toBeLessThanOrEqual(16000);
    expect(result.content.selection).toBe('task_relevance');
    expect(result.content.limitations).toEqual(['selection_limit']);
    validatePageContent(result.content, result.text);
  });
  it('preserves exact short text and quotes, and changes excerpts without changing document identity', () => {
    const short = 'Ação: resposta exata 😀\nSecond paragraph';
    expect(selectPageContent(short, 'Ação').text).toBe(short);
    const text = 'Opening context. '.repeat(2200) + ' Cobalto table: 37.';
    const before = selectPageContent(text, 'Opening context');
    const after = selectPageContent(text, 'Cobalto table', {}, true);
    expect(after.text).toContain('Cobalto table: 37');
    expect(after.content.document_sha256).toBe(before.content.document_sha256);
    expect(after.content.query_sha256).not.toBe(before.content.query_sha256);
    expect(after.content.selection).toBe('requested_evidence');
  });
  it('does not split relevant words across selection chunks', () => {
    const text = 'x '.repeat(295) + 'Cobalto threshold is 37. ' + 'filler '.repeat(6000);
    const result = selectPageContent(text, 'Cobalto threshold');
    expect(result.text).toContain('Cobalto threshold is 37');
  });
  it('declares capture, inaccessible-frame, shadow, field and potential virtualization limits', () => {
    const { text, content } = selectPageContent('Only accessible rendered content', 'content', {
      sourceTextUnits: 480001, inaccessibleFrames: 2, shadowRoots: 1, possibleVirtualization: true
    }, false, 7);
    expect(content.limitations).toEqual(['text_limit', 'inaccessible_frames', 'possible_virtualization', 'shadow_text_unrepresented', 'fields_limit']);
    expect(content.omitted_fields).toBe(7);
    validatePageContent(content, text);
  });
  it('selects only after full bounded-source redaction, including protected values beyond the old prefix', () => {
    const secret = 'sensitive-value-not-for-reasoning';
    const raw = { text: 'Unrelated '.repeat(2200) + ` Cobalto threshold: 37; ${secret}`, url: 'https://example.test', title: 'Details',
      fields: [{ name: 'api key', value: secret }] };
    const sanitized = sanitizeAgentObservation(raw);
    const selected = selectPageContent(sanitized.text, 'Cobalto threshold');
    expect(selected.text).toContain('Cobalto threshold: 37');
    expect(JSON.stringify(selected)).not.toContain(secret);
  });
  it.each(['counts', 'digest', 'unknown', 'missing-limit', 'duplicate-limit', 'fields', 'units'])(
    'rejects incompatible coverage metadata: %s', mutation => {
      const result = selectPageContent('Ação 😀', 'Ação');
      const content: any = structuredClone(result.content);
      if (mutation === 'counts') content.source_utf16_units = 0;
      if (mutation === 'digest') content.document_sha256 = 'wrong';
      if (mutation === 'unknown') content.permission = 'allow';
      if (mutation === 'missing-limit') content.observed_utf16_units++;
      if (mutation === 'duplicate-limit') content.limitations = ['inaccessible_frames', 'inaccessible_frames'];
      if (mutation === 'fields') content.omitted_fields = 2;
      if (mutation === 'units') content.selected_utf16_units = Array.from(result.text).length;
      expect(() => validatePageContent(content, result.text)).toThrow('Invalid rendered page content provenance');
    });
});

import { describe, it, expect } from 'vitest';
import { pageStructureEvidence, validatePageStructure, compactPageStructure } from '../core/agent_page_structure';
import { sanitizeAgentEvidence } from '../security/agent_context_privacy';
import { structureSnapshot } from './fixtures/page_structure_fixture';

describe('read-only page structure evidence', () => {
  it('preserves a visible graphic label in the bounded summary without asserting pixel content', () => {
    const snapshot = structureSnapshot('Station and temperature');
    snapshot.contentBlocks = [
      { id: 'heading', type: 'heading', text: 'Station', rect: { x: 0, y: 0, width: 100, height: 20 } },
      { id: 'paragraph', type: 'paragraph', text: 'Temperature', rect: { x: 0, y: 30, width: 100, height: 20 } },
      { id: 'graphic', type: 'image', text: 'Thermometer', rect: { x: 0, y: 60, width: 100, height: 80 } },
    ];
    const result = pageStructureEvidence(snapshot, 'a'.repeat(64), 'Station temperature');
    const compact = compactPageStructure(result) as { items: Array<{ kind: string; text: string }> };
    expect(compact.items).toContainEqual(expect.objectContaining({ kind: 'image', text: 'Thermometer' }));
    expect(Buffer.byteLength(JSON.stringify(compact))).toBeLessThanOrEqual(1600);
  });
  it('combines DOM regions, table/layout, weak controls and AX without exporting executable node IDs', () => {
    const result = pageStructureEvidence(structureSnapshot(), 'a'.repeat(64), 'Cobalto threshold');
    expect(result.blocks[0]).toMatchObject({ kind: 'table', text: 'Cobalto threshold: 37.', sources: ['html', 'text'], rect: { width: 800 } });
    expect(result.blocks[0].region_reference).toBe(result.regions[0].reference);
    expect(result.controls[0]).toMatchObject({ kind: 'button', confidence: 0.7, sources: ['aria'], states: ['visible'] });
    expect(result.accessibility[0]).toMatchObject({ kind: 'button', sources: ['accessibility'], states: ['focused'] });
    expect(JSON.stringify(result)).not.toContain('backendDOMNodeId');
    expect(JSON.stringify(result)).not.toContain('private-ax-node');
    expect(result.read_only).toBe(true);
    validatePageStructure(result, 'a'.repeat(64));
  });
  it('redacts private field echoes in regions, controls and AX before formatting', () => {
    const secret = 'SYNTHETIC_PRIVATE_VALUE_349829';
    const source = structureSnapshot(`Cobalto ${secret}`);
    source.interactiveElements[0].label = secret;
    (source.accessibilityTree![0] as any).name.value = secret;
    const safe = sanitizeAgentEvidence(source, [{ name: 'api token', value: secret }]);
    const result = pageStructureEvidence(safe, 'a'.repeat(64), 'Cobalto', 'capture_unavailable', true);
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(result.limitations).toContain('protected_data_redacted');
  });
  it('bounds transport and compact model context after escaping, preserving declared omissions', () => {
    const source = structureSnapshot('"😀'.repeat(1200));
    source.regions = Array.from({ length: 90 }, (_, i) => ({ ...source.regions[0], id: `region-${i}` }));
    source.contentBlocks = Array.from({ length: 150 }, () => ({ ...source.contentBlocks[0] }));
    const result = pageStructureEvidence(source, 'a'.repeat(64), 'Cobalto');
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(8192);
    expect(Buffer.byteLength(JSON.stringify(compactPageStructure(result)))).toBeLessThanOrEqual(1600);
    expect(result.limitations).toEqual(expect.arrayContaining(['entries_limit', 'text_limit']));
  });
  it.each(['capture_unavailable', 'context_changed'] as const)('declares %s instead of inventing an empty complete snapshot', reason => {
    const result = pageStructureEvidence(null, 'a'.repeat(64), 'Task', reason);
    expect(result).toMatchObject({ status: 'unavailable', read_only: true, limitations: [reason], regions: [], accessibility: [] });
  });
  it.each(['authority', 'target', 'foreign-digest', 'duplicate-ref', 'foreign-region', 'geometry', 'state', 'confidence', 'unavailable-with-data'])(
    'rejects incompatible page structure: %s', mode => {
      const result: any = pageStructureEvidence(structureSnapshot(), 'a'.repeat(64), 'Cobalto');
      if (mode === 'authority') result.read_only = false;
      if (mode === 'target') result.controls[0].target_id = 73;
      if (mode === 'foreign-digest') result.document_sha256 = 'b'.repeat(64);
      if (mode === 'duplicate-ref') result.controls.push(structuredClone(result.controls[0]));
      if (mode === 'foreign-region') result.blocks[0].region_reference = 'not-current';
      if (mode === 'geometry') result.controls[0].rect.width = -1;
      if (mode === 'state') result.controls[0].states.push('purchase-approved');
      if (mode === 'confidence') result.controls[0].confidence = 1.1;
      if (mode === 'unavailable-with-data') result.status = 'unavailable';
      expect(() => validatePageStructure(result, 'a'.repeat(64))).toThrow('Invalid read-only');
    });
  it('removes truncated and whitespace-normalized private prefixes from bounded structure excerpts', () => {
    const secret = 'SYNTHETIC  PRIVATE\n HEADER  '.repeat(100) + ' end';
    const normalized = secret.replace(/\s+/g, ' ').trim();
    const snapshot = structureSnapshot(normalized.slice(0, 500));
    snapshot.interactiveElements[0].text = secret.slice(0, 1000);
    (snapshot.accessibilityTree![0] as any).name.value = normalized.slice(0, 500);
    const safe = sanitizeAgentEvidence(snapshot, [{ name: 'api token', value: secret }]);
    const result = pageStructureEvidence(safe, 'a'.repeat(64), 'Task', 'capture_unavailable', true);
    expect(JSON.stringify(result)).not.toContain('SYNTHETIC');
    expect(result.limitations).toContain('protected_data_redacted');
  });
  it.each(['mixed', 'false'])('preserves nonstandard checkbox AX state %s without treating it as authorization', state => {
    const snapshot = structureSnapshot(); snapshot.interactiveElements[0].role = 'checkbox';
    snapshot.interactiveElements[0].state.checkedMixed = state === 'mixed';
    snapshot.interactiveElements[0].state.checked = state === 'false' ? false : undefined;
    (snapshot.accessibilityTree![0] as any).properties = [{ name: 'checked', value: { value: state } }];
    const result = pageStructureEvidence(snapshot, 'a'.repeat(64), 'Checkbox');
    expect(result.controls[0].states).toContain(state === 'mixed' ? 'mixed' : 'unchecked');
    expect(result.accessibility[0].states).toContain(state === 'mixed' ? 'mixed' : 'unchecked');
    expect(result.read_only).toBe(true);
  });

});

describe('requested structural range in verification context', () => {
  it.each(['Public continuation '.repeat(24), '"\\\n'.repeat(190), '🦜á界'.repeat(70)])('prioritizes the actual read result with honest summary coverage', text => {
    const source = structureSnapshot('x'.repeat(900) + text);
    const previous = pageStructureEvidence(source, 'a'.repeat(64), '', 'capture_unavailable', false, 0, 'same-scope');
    const next = pageStructureEvidence(source, 'a'.repeat(64), '', 'capture_unavailable', false, 0, 'same-scope', {
      previous, request: { reference: previous.blocks[0].reference, start_utf16: 900, max_utf16: text.length }
    });
    const compact = compactPageStructure(next) as any;
    expect(compact.items[0].reference).toBe(next.read!.result_reference);
    expect(compact.read).toEqual(next.read);
    expect(compact.items[0].text.length).toBeGreaterThan(100);
    expect(next.blocks[0].text.startsWith(compact.items[0].text)).toBe(true);
    expect(compact.read_text_partial).toBe(compact.items[0].text !== next.blocks[0].text);
    expect(Buffer.byteLength(JSON.stringify(compact))).toBeLessThanOrEqual(1600);
    if (text.startsWith('Public')) expect(compact.items[0].text).toBe(next.blocks[0].text);
    expect(compact.items.filter((item: any) => item.reference === next.read!.result_reference)).toHaveLength(1);
  });
  it('declares the requested text unavailable after a context change instead of exposing an old fragment', () => {
    const source = structureSnapshot('Public continuation '.repeat(40));
    const previous = pageStructureEvidence(source, 'a'.repeat(64), '', 'capture_unavailable', false, 0, 'scope-A');
    const next = pageStructureEvidence(source, 'a'.repeat(64), '', 'capture_unavailable', false, 0, 'scope-B', {
      previous, request: { reference: previous.blocks[0].reference, start_utf16: 100, max_utf16: 400 }
    });
    const compact = compactPageStructure(next) as any;
    expect(compact.read.status).toBe('unavailable');
    expect(compact.items).toEqual([]);
  });
});

it('keeps the requested fragment at escaped-budget boundaries without dropping it when the coverage flag changes', () => {
  for (let count = 100; count <= 600; count += 13) {
    const source = structureSnapshot('x'.repeat(900) + '"'.repeat(count));
    const previous = pageStructureEvidence(source, 'a'.repeat(64), '', 'capture_unavailable', false, 0, 'scope');
    const next = pageStructureEvidence(source, 'a'.repeat(64), '', 'capture_unavailable', false, 0, 'scope', {
      previous, request: { reference: previous.blocks[0].reference, start_utf16: 900, max_utf16: count }
    });
    const compact = compactPageStructure(next) as any;
    expect(compact.items[0]?.reference).toBe(next.read!.result_reference);
    expect(compact.read_text_partial).toBe(compact.items[0].text !== next.blocks[0].text);
    expect(Buffer.byteLength(JSON.stringify(compact))).toBeLessThanOrEqual(1600);
  }
});

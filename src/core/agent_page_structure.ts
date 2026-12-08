import { createHash } from 'crypto';
import { createObservationId } from './observation_id';
import { parseStructureRead, validateStructureReadReceipt, type StructureReadRequest, type StructureReadReceipt, type StructureCaptureHint } from './structure_read';
import { contextualExcerpt } from './context_excerpt';
import type { PageUnderstandingSnapshot, PageRect } from '../ai/page_snapshot';

export interface StructureFragment {
  reference: string;
  region_reference: string | null;
  kind: string;
  text: string;
  rect: PageRect | null;
  states: string[];
  sources: string[];
  confidence: number;
}
export interface PageStructureEvidence {
  schema_version: 1;
  capture_epoch: number;
  document_sha256: string;
  read_only: true;
  status: 'available' | 'unavailable';
  limitations: string[];
  regions: StructureFragment[];
  blocks: StructureFragment[];
  controls: StructureFragment[];
  accessibility: StructureFragment[];
  read?: StructureReadReceipt;
}
const groups = ['regions', 'blocks', 'controls', 'accessibility'] as const;
type ReadEntry = { group: typeof groups[number]; index: number; digest: string; partial: boolean; prefixUnits: number; prefixDigest: string };
// Only hashes and indices survive projection, never raw or sanitized page text.
// Weak ownership follows the accepted page evidence's lifetime.
const readBindings = new WeakMap<PageStructureEvidence, { context: string; entries: Map<string, ReadEntry> }>();

export function structureReadCaptureHint(previous: PageStructureEvidence, request: StructureReadRequest): StructureCaptureHint | undefined {
  const source = readBindings.get(previous)?.entries.get(parseStructureRead(request).reference);
  if (!source || source.group === 'accessibility') return undefined;
  return { group: source.group, index: source.index };
}
const allowedLimits = ['capture_unavailable', 'context_changed', 'ax_unavailable', 'partial_document', 'entries_limit', 'text_limit', 'protected_data_redacted'];
const allowedStates = ['editable', 'disabled', 'focused', 'expanded', 'collapsed', 'selected', 'checked', 'unchecked', 'visible', 'mixed'];
const allowedSources = ['html', 'aria', 'attribute', 'layout', 'style', 'behavior', 'text', 'visual', 'accessibility'];
function bounded(value: unknown, bytes: number): string {
  let result = '';
  for (const point of String(value ?? '')) { if (Buffer.byteLength(result + point) > bytes) break; result += point; }
  return result;
}
function rect(value: any): PageRect | null {
  return value && ['x', 'y', 'width', 'height'].every(key => typeof value[key] === 'number' && Number.isFinite(value[key]) && Math.abs(value[key]) <= 1e7) &&
    value.width >= 0 && value.height >= 0 ? { x: value.x, y: value.y, width: value.width, height: value.height } : null;
}
const textValue = (value: any): string => typeof value === 'string' ? value : typeof value?.value === 'string' ? value.value : '';

/** Only semantic evidence references. Native action targets come from the
 * independent, live ActionAgent/DOM lease; these references never authorize input. */
export function pageStructureEvidence(snapshot: PageUnderstandingSnapshot | null, documentSha: string, query: string,
  unavailableReason: 'capture_unavailable' | 'context_changed' = 'capture_unavailable', redacted = false, captureEpoch = 0,
  readContext?: string, read?: { previous: PageStructureEvidence; request: StructureReadRequest; expanded?: boolean }): PageStructureEvidence {
  const result: PageStructureEvidence = { schema_version: 1, capture_epoch: captureEpoch, document_sha256: documentSha, read_only: true,
    status: snapshot ? 'available' : 'unavailable', limitations: [], regions: [], blocks: [], controls: [], accessibility: [] };
  const limit = (name: string) => { if (!result.limitations.includes(name)) result.limitations.push(name); };
  if (!snapshot) { limit(unavailableReason); if (read) result.read = { source_reference: parseStructureRead(read.request).reference, result_reference: null, start_utf16: read.request.start_utf16, read_utf16: 0, total_utf16: null, status: 'unavailable', reason: 'context_changed' }; return result; }
  if (snapshot.contentPartial) limit('partial_document');
  if (redacted) limit('protected_data_redacted');
  if (!snapshot.accessibilityTree) limit('ax_unavailable');
  const nonce = createObservationId();
  const candidates = new Map<string, { fragment: StructureFragment; text: string; partial: boolean }>();
  const regionRefs = new Map(snapshot.regions.map((region, index) => [region.id, `r-${nonce}-${index}`]));
  const folded = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const terms = new Set(folded(query).split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= 3).slice(0, 80));
  const rank = (items: StructureFragment[]) => items.map((item, index) => {
    const text = folded(`${item.kind} ${item.text}`);
    return { item, index, score: [...terms].filter(term => text.includes(term)).length };
  })
    .sort((a, b) => b.score - a.score || a.index - b.index).map(entry => entry.item);
  const fragment = (reference: string, parent: string | undefined, kind: unknown, text: unknown, box: unknown,
    states: string[], sources: string[], confidence: unknown, capturePartial = false): StructureFragment => {
    const value = String(text ?? ''); const clipped = contextualExcerpt(value, query, 600);
    if (value !== clipped || capturePartial) limit('text_limit');
    const item: StructureFragment = { reference, region_reference: parent && result.regions.some(region => region.reference === regionRefs.get(parent)) ? regionRefs.get(parent)! : null,
      kind: bounded(kind, 48), text: clipped, rect: rect(box), states: [...new Set(states.filter(state => allowedStates.includes(state)))].slice(0, 10),
      sources: [...new Set(sources.filter(source => allowedSources.includes(source)))].slice(0, 4),
      confidence: typeof confidence === 'number' && Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0 };
    candidates.set(reference, { fragment: item, text: value, partial: capturePartial });
    return item;
  };
  const add = (group: typeof groups[number], candidates: StructureFragment[], count: number) => {
    if (candidates.length > count) limit('entries_limit');
    for (const item of rank(candidates).slice(0, count)) {
      result[group].push(item);
      if (Buffer.byteLength(JSON.stringify(result)) > 7800) { result[group].pop(); limit('entries_limit'); }
    }
  };
  add('regions', snapshot.regions.map(region => fragment(regionRefs.get(region.id)!, undefined, region.role,
    [region.label, region.text].filter(Boolean).join(': '), region.rect, [], region.signals.map(signal => signal.source), region.confidence, Boolean(region.textPartial))), 8);
  add('blocks', snapshot.contentBlocks.map((block, i) => fragment(`b-${nonce}-${i}`, block.regionId, block.type,
    block.text, block.rect, [], ['html', 'text'], 1, Boolean(block.textPartial))), 12);
  add('controls', snapshot.interactiveElements.map((element, i) => fragment(`c-${nonce}-${i}`, element.regionId, element.role || element.tag,
    [element.label, element.text].filter(Boolean).join(': '), element.rect,
    [element.editable ? 'editable' : '', element.disabled ? 'disabled' : '', element.state.focused ? 'focused' : '',
      element.state.visible ? 'visible' : '', element.state.expanded === undefined ? '' : element.state.expanded ? 'expanded' : 'collapsed',
      element.state.selected ? 'selected' : '', element.state.checkedMixed ? 'mixed' : element.state.checked === undefined ? '' : element.state.checked ? 'checked' : 'unchecked'],
    element.signals.map(signal => signal.source), element.confidence, Boolean(element.textPartial))), 12);
  add('accessibility', (snapshot.accessibilityTree ?? []).filter((raw: any) => raw && !raw.ignored).map((raw: any, i) =>
    fragment(`a-${nonce}-${i}`, undefined, textValue(raw.role), [textValue(raw.name), textValue(raw.description)].filter(Boolean).join(': '), null,
      (raw.properties ?? []).flatMap((property: any) => { const value=property?.value?.value;
        if(property.name==='checked')return value==='mixed'?['mixed']:value===true||value==='true'?['checked']:value===false||value==='false'?['unchecked']:[];
        if(property.name==='expanded'&&(value===false||value==='false'))return ['collapsed'];
        return value===true||value==='true'?[property.name]:[]; }), ['accessibility'], 1)), 16);
  const context = readContext ? JSON.stringify([readContext, documentSha, captureEpoch]) : undefined;
  const fingerprint = (candidate: { fragment: StructureFragment; text: string }, text = candidate.text) => createHash('sha256').update(JSON.stringify([
    candidate.fragment.kind, text, candidate.fragment.rect, candidate.fragment.states, candidate.fragment.sources,
  ])).digest('hex');
  const entry = (candidate: { fragment: StructureFragment; text: string; partial: boolean }): ReadEntry => {
    const parts = candidate.fragment.reference.split('-');
    // Boundary redaction may conservatively replace a short clipped suffix.
    // Keep a separately hashed, Unicode-safe prefix before that boundary.
    let prefixUnits = candidate.partial ? Math.max(0, candidate.text.length - 32) : candidate.text.length;
    if (prefixUnits > 0 && /[\uD800-\uDBFF]/.test(candidate.text[prefixUnits - 1])) prefixUnits--;
    const digest = fingerprint(candidate);
    return { group: ({ r: 'regions', b: 'blocks', c: 'controls', a: 'accessibility' } as const)[parts[0] as 'r' | 'b' | 'c' | 'a'],
      index: Number(parts.at(-1)), digest, partial: candidate.partial,
      prefixUnits, prefixDigest: prefixUnits === candidate.text.length ? digest : fingerprint(candidate, candidate.text.slice(0, prefixUnits)) };
  };
  if (read) {
    const request = parseStructureRead(read.request);
    const prior = readBindings.get(read.previous), source = prior?.entries.get(request.reference);
    const found = source && [...candidates.values()].find(candidate => { const current = entry(candidate); return current.group === source.group && current.index === source.index; });
    let reason: StructureReadReceipt['reason'] = !source ? 'reference_unavailable' : !context || prior!.context !== context ? 'context_changed' :
      !found || (fingerprint(found) !== source.digest && !(read.expanded && source.partial && source.prefixUnits > 0 && found.text.length >= source.prefixUnits && fingerprint(found, found.text.slice(0, source.prefixUnits)) === source.prefixDigest)) ? 'fragment_changed' : null;
    const text = found?.text ?? '';
    if (!reason && (text.length > 2_000_000 || request.start_utf16 >= text.length || /[\uDC00-\uDFFF]/.test(text[request.start_utf16] ?? '') || ((text.codePointAt(request.start_utf16) ?? 0) > 0xffff && request.max_utf16 < 2))) reason = 'range_unavailable';
    for (const group of groups) result[group] = [];
    if (reason) result.read = { source_reference: request.reference, result_reference: null, start_utf16: request.start_utf16,
      read_utf16: 0, total_utf16: null, status: 'unavailable', reason };
    else {
      let end = Math.min(text.length, request.start_utf16 + request.max_utf16);
      if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
      const selected = bounded(text.slice(request.start_utf16, end), 600);
      const item = { ...found!.fragment, text: selected, region_reference: null };
      result[source!.group].push(item);
      result.read = { source_reference: request.reference, result_reference: item.reference, start_utf16: request.start_utf16,
        read_utf16: selected.length, total_utf16: text.length, status: 'available', reason: null, ...(read.expanded ? { source_partial: found!.partial } : {}) };
      if (request.start_utf16 || selected.length < text.length) limit('text_limit');
    }
  }
  if (context) {
    const entries = new Map<string, ReadEntry>();
    for (const group of groups) for (const item of result[group]) entries.set(item.reference, entry(candidates.get(item.reference)!));
    readBindings.set(result, { context, entries });
  }
  validatePageStructure(result, documentSha);
  return result;
}

export function validatePageStructure(value: PageStructureEvidence, documentSha: string): void {
  const fail = (): never => { throw new Error('Invalid read-only page structure evidence'); };
  const exact = (item: any, keys: string[]) => item && typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length === keys.length && keys.every(key => Object.hasOwn(item, key));
  if (!exact(value, ['schema_version', 'capture_epoch', 'document_sha256', 'read_only', 'status', 'limitations', ...groups, ...(value && Object.hasOwn(value, 'read') ? ['read'] : [])]) ||
      value.schema_version !== 1 || !Number.isSafeInteger(value.capture_epoch) || value.capture_epoch < 0 || value.document_sha256 !== documentSha || !/^[a-f\d]{64}$/.test(documentSha) || value.read_only !== true ||
      !['available', 'unavailable'].includes(value.status) || !Array.isArray(value.limitations) || value.limitations.length > 7 ||
      new Set(value.limitations).size !== value.limitations.length || value.limitations.some(item => !allowedLimits.includes(item)) ||
      Buffer.byteLength(JSON.stringify(value)) > 8192) return fail();
  const refs = new Set<string>();
  for (const [index, group] of groups.entries()) {
    if (!Array.isArray(value[group]) || value[group].length > [8, 12, 12, 16][index]) return fail();
    for (const item of value[group]) {
      if (!exact(item, ['reference', 'region_reference', 'kind', 'text', 'rect', 'states', 'sources', 'confidence']) ||
          typeof item.reference !== 'string' || item.reference.length > 96 || !new RegExp(`^${['r', 'b', 'c', 'a'][index]}-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}-\\d+$`).test(item.reference) ||
          refs.has(item.reference) || typeof item.kind !== 'string' || Buffer.byteLength(item.kind) > 48 ||
          typeof item.text !== 'string' || Buffer.byteLength(item.text) > 600 ||
          (item.rect !== null && (!exact(item.rect, ['x', 'y', 'width', 'height']) || !rect(item.rect))) ||
          typeof item.confidence !== 'number' || !Number.isFinite(item.confidence) || item.confidence < 0 || item.confidence > 1 ||
          !Array.isArray(item.states) || item.states.length > 10 || new Set(item.states).size !== item.states.length || item.states.some(v => !allowedStates.includes(v)) ||
          !Array.isArray(item.sources) || item.sources.length > 4 || new Set(item.sources).size !== item.sources.length || item.sources.some(v => !allowedSources.includes(v)) ||
          (item.region_reference !== null && (typeof item.region_reference !== 'string' || !value.regions.some(region => region.reference === item.region_reference)))) return fail();
      refs.add(item.reference);
    }
  }
  if (value.read) {
    validateStructureReadReceipt(value.read, groups.flatMap(group => value[group]));
    if (value.read.source_partial === true && !value.limitations.includes('text_limit')) return fail();
  }
  if (value.status === 'unavailable' && (!value.limitations.length || groups.some(group => value[group].length))) return fail();
}

/** Small model context, not a second capture or a complete structure claim. */
export function compactPageStructure(value: PageStructureEvidence): unknown {
  const result = { read_only: true, status: value.status, limitations: value.limitations, partial: true,
    ...(value.read ? { read: value.read, read_text_partial: value.read.status === 'available' } : {}), items: [] as Array<{ reference: string; source: string; kind: string; text: string; states: string[] }> };
  // An accepted range read is already a bounded, sanitized fragment. Reserve
  // its complete transmitted text before the incidental compact context so a
  // verifier can inspect the requested continuation rather than another prefix.
  const requested = value.read?.status === 'available' ? value.read.result_reference : undefined;
  const entries = groups.flatMap(group => value[group].map(item => ({ group, item })));
  const read = entries.find(({ item }) => item.reference === requested);
  // Preserve one visible graphic in the bounded summary even when headings or
  // prose rank ahead of it. Its label is metadata, never proof of its pixels.
  const graphic = value.blocks.find(item => item.kind === 'image');
  const selected = [...(read ? [read] : []),
    ...value.regions.slice(0, 2).map(item => ({ group: 'regions' as const, item })),
    ...(graphic ? [{ group: 'blocks' as const, item: graphic }] : []),
    ...groups.filter(group => group !== 'regions').flatMap(group => value[group].slice(0, 2).map(item => ({ group, item })))];
  const seen = new Set<string>();
  for (const { group, item } of selected) {
    if (seen.has(item.reference)) continue;
    seen.add(item.reference);
    const compact = { reference: item.reference, source: group, kind: item.kind,
      text: bounded(item.text, item.reference === requested ? 600 : 100), states: item.states };
    result.items.push(compact);
    if (item.reference === requested) {
      // JSON escaping can cost more than the field's UTF-8 budget. Keep the
      // receipt intact and declare any extra omission in this model summary.
      result.read_text_partial = false; // Reserve the longer JSON boolean while fitting.
      let low = 0, high = Buffer.byteLength(compact.text);
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        compact.text = bounded(item.text, middle);
        if (Buffer.byteLength(JSON.stringify(result)) <= 1600) low = middle;
        else high = middle - 1;
      }
      compact.text = bounded(item.text, low);
      result.read_text_partial = compact.text !== item.text;
    }
    if (Buffer.byteLength(JSON.stringify(result)) > 1600) result.items.pop();
  }
  return result;
}

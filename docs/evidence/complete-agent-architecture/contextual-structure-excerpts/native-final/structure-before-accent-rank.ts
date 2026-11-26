import { randomUUID } from 'crypto';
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
}
const groups = ['regions', 'blocks', 'controls', 'accessibility'] as const;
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
  unavailableReason: 'capture_unavailable' | 'context_changed' = 'capture_unavailable', redacted = false, captureEpoch = 0): PageStructureEvidence {
  const result: PageStructureEvidence = { schema_version: 1, capture_epoch: captureEpoch, document_sha256: documentSha, read_only: true,
    status: snapshot ? 'available' : 'unavailable', limitations: [], regions: [], blocks: [], controls: [], accessibility: [] };
  const limit = (name: string) => { if (!result.limitations.includes(name)) result.limitations.push(name); };
  if (!snapshot) { limit(unavailableReason); return result; }
  if (snapshot.contentPartial) limit('partial_document');
  if (redacted) limit('protected_data_redacted');
  if (!snapshot.accessibilityTree) limit('ax_unavailable');
  const nonce = randomUUID();
  const regionRefs = new Map(snapshot.regions.map((region, index) => [region.id, `r-${nonce}-${index}`]));
  const terms = new Set(query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= 3).slice(0, 80));
  const rank = (items: StructureFragment[]) => items.map((item, index) => ({ item, index,
    score: [...terms].filter(term => item.text.toLowerCase().includes(term)).length }))
    .sort((a, b) => b.score - a.score || a.index - b.index).map(entry => entry.item);
  const fragment = (reference: string, parent: string | undefined, kind: unknown, text: unknown, box: unknown,
    states: string[], sources: string[], confidence: unknown): StructureFragment => {
    const value = String(text ?? ''); const clipped = contextualExcerpt(value, query, 600);
    if (value !== clipped) limit('text_limit');
    return { reference, region_reference: parent && result.regions.some(region => region.reference === regionRefs.get(parent)) ? regionRefs.get(parent)! : null,
      kind: bounded(kind, 48), text: clipped, rect: rect(box), states: [...new Set(states.filter(state => allowedStates.includes(state)))].slice(0, 10),
      sources: [...new Set(sources.filter(source => allowedSources.includes(source)))].slice(0, 4),
      confidence: typeof confidence === 'number' && Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0 };
  };
  const add = (group: typeof groups[number], candidates: StructureFragment[], count: number) => {
    if (candidates.length > count) limit('entries_limit');
    for (const item of rank(candidates).slice(0, count)) {
      result[group].push(item);
      if (Buffer.byteLength(JSON.stringify(result)) > 7800) { result[group].pop(); limit('entries_limit'); }
    }
  };
  add('regions', snapshot.regions.map(region => fragment(regionRefs.get(region.id)!, undefined, region.role,
    [region.label, region.text].filter(Boolean).join(': '), region.rect, [], region.signals.map(signal => signal.source), region.confidence)), 8);
  add('blocks', snapshot.contentBlocks.map((block, i) => fragment(`b-${nonce}-${i}`, block.regionId, block.type,
    block.text, block.rect, [], ['html', 'text'], 1)), 12);
  add('controls', snapshot.interactiveElements.map((element, i) => fragment(`c-${nonce}-${i}`, element.regionId, element.role || element.tag,
    [element.label, element.text].filter(Boolean).join(': '), element.rect,
    [element.editable ? 'editable' : '', element.disabled ? 'disabled' : '', element.state.focused ? 'focused' : '',
      element.state.visible ? 'visible' : '', element.state.expanded === undefined ? '' : element.state.expanded ? 'expanded' : 'collapsed',
      element.state.selected ? 'selected' : '', element.state.checkedMixed ? 'mixed' : element.state.checked === undefined ? '' : element.state.checked ? 'checked' : 'unchecked'],
    element.signals.map(signal => signal.source), element.confidence)), 12);
  add('accessibility', (snapshot.accessibilityTree ?? []).filter((raw: any) => raw && !raw.ignored).map((raw: any, i) =>
    fragment(`a-${nonce}-${i}`, undefined, textValue(raw.role), [textValue(raw.name), textValue(raw.description)].filter(Boolean).join(': '), null,
      (raw.properties ?? []).flatMap((property: any) => { const value=property?.value?.value;
        if(property.name==='checked')return value==='mixed'?['mixed']:value===true||value==='true'?['checked']:value===false||value==='false'?['unchecked']:[];
        if(property.name==='expanded'&&(value===false||value==='false'))return ['collapsed'];
        return value===true||value==='true'?[property.name]:[]; }), ['accessibility'], 1)), 16);
  validatePageStructure(result, documentSha);
  return result;
}

export function validatePageStructure(value: PageStructureEvidence, documentSha: string): void {
  const fail = (): never => { throw new Error('Invalid read-only page structure evidence'); };
  const exact = (item: any, keys: string[]) => item && typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length === keys.length && keys.every(key => Object.hasOwn(item, key));
  if (!exact(value, ['schema_version', 'capture_epoch', 'document_sha256', 'read_only', 'status', 'limitations', ...groups]) ||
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
  if (value.status === 'unavailable' && (!value.limitations.length || groups.some(group => value[group].length))) return fail();
}

/** Small model context, not a second capture or a complete structure claim. */
export function compactPageStructure(value: PageStructureEvidence): unknown {
  const result = { read_only: true, status: value.status, limitations: value.limitations, partial: true,
    items: [] as Array<{ source: string; kind: string; text: string; states: string[] }> };
  for (const group of groups) for (const item of value[group].slice(0, 2)) {
    result.items.push({ source: group, kind: item.kind, text: bounded(item.text, 100), states: item.states });
    if (Buffer.byteLength(JSON.stringify(result)) > 1600) result.items.pop();
  }
  return result;
}

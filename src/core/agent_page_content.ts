import { validateControlFacts, type ControlFacts } from './agent_control_facts';
import { validateObservationWindow, type ObservationWindowEvidence } from './agent_observation_window';
import { validatePageStructure, type PageStructureEvidence } from './agent_page_structure';
import { createHash } from 'crypto';

/** Counts and digests describe the rendered text read, never document completeness. */
export interface PageContentEvidence {
  viewport?: { offset_y: number; height: number; document_height: number };
  native_tabs_baseline?: { tab_ids: string[]; active_tab_id: string };
  native_zoom_baseline?: { factor: number; default_factor: number };
  control_facts?: ControlFacts;
  structure?: PageStructureEvidence;
  window?: ObservationWindowEvidence;
  schema_version: 1;
  source_utf16_units: number;
  observed_utf16_units: number;
  selected_utf16_units: number;
  selection: 'prefix' | 'task_relevance' | 'requested_evidence';
  document_sha256: string;
  query_sha256: string;
  limitations: Array<'text_limit' | 'selection_limit' | 'inaccessible_frames' | 'possible_virtualization' | 'shadow_text_unrepresented' | 'fields_limit'>;
  omitted_fields: number;
}
export interface DocumentReadStats {
  mutationEpoch?: number;
  documentId?: string;
  documentRoots?: string[];
  sourceTextUnits?: number;
  inaccessibleFrames?: number;
  shadowRoots?: number;
  possibleVirtualization?: boolean;
}
const terms = (text: string, limit = Number.POSITIVE_INFINITY): Set<string> => new Set(text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= 3).slice(0, limit));
const normalize = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Scope the bounded reread history to the actual document, not just its text. */
export function evidenceReadSourceKey(revision: number, url: string, documentId: string | undefined, documentSha256: string): string {
  return createHash('sha256').update(JSON.stringify([revision, url, documentId ?? null, documentSha256])).digest('hex');
}
function endAt(text: string, start: number, size: number): number {
  let end = Math.min(text.length, start + size);
  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
  return end;
}

/** Select after redaction, over the whole bounded read rather than its prefix.
 * Query words only rank evidence; they never become selectors, code or actions. */
export function selectPageContent(text: string, query: string, stats: DocumentReadStats = {}, requested = false,
  omittedFields = 0, maxBytes = 16_000): { text: string; content: PageContentEvidence } {
  const queryWords = terms(query, 80);
  const chunks: Array<{ start: number; text: string; score: number }> = [];
  for (let start = 0; start < text.length;) {
    let end = endAt(text, start, 600);
    if (end < text.length && /[\p{L}\p{N}]/u.test(text[end]) && /[\p{L}\p{N}]/u.test(text[end - 1])) {
      const lastSpace = text.lastIndexOf(' ', end);
      if (lastSpace > start + 300) end = lastSpace + 1;
    }
    let contextStart = Math.max(0, start - 120);
    if (contextStart > 0 && /[\uDC00-\uDFFF]/.test(text[contextStart])) contextStart++;
    const contextEnd = endAt(text, end, 120);
    const fragment = text.slice(contextStart, contextEnd);
    const words = terms(fragment);
    chunks.push({ start: contextStart, text: fragment, score: [...queryWords].filter(word => words.has(word)).length });
    start = end;
  }
  const ranked = [...chunks].sort((a, b) => b.score - a.score || a.start - b.start);
  const ranges: Array<{ start: number; end: number }> = [];
  let used = 0;
  for (const chunk of ranked) {
    if (ranges.some(range => chunk.start < range.end && chunk.start + chunk.text.length > range.start)) continue;
    const remaining = maxBytes - used - (ranges.length ? 2 : 0);
    if (remaining <= 0) break;
    let value = chunk.text;
    if (Buffer.byteLength(value, 'utf8') > remaining) {
      value = ''; for (const point of chunk.text) { if (Buffer.byteLength(value + point, 'utf8') > remaining) break; value += point; }
    }
    if (!value) continue;
    ranges.push({ start: chunk.start, end: chunk.start + value.length });
    used += Buffer.byteLength(value, 'utf8') + (ranges.length > 1 ? 2 : 0);
  }
  // Preserve the original text when it fits, including exact quote boundaries.
  let output = Buffer.byteLength(text, 'utf8') <= maxBytes ? text : ranges.sort((a, b) => a.start - b.start)
    .map(({ start, end }) => text.slice(start, end)).join('\n\n');
  if (output !== text && output.length >= text.length) output = output.slice(0, endAt(output, 0, Math.max(0, text.length - 1)));
  const sourceUnits = Number.isSafeInteger(stats.sourceTextUnits) && stats.sourceTextUnits! >= text.length ? stats.sourceTextUnits! : text.length;
  const limitations: PageContentEvidence['limitations'] = [];
  if (sourceUnits > text.length) limitations.push('text_limit');
  if (output !== text) limitations.push('selection_limit');
  if (stats.inaccessibleFrames) limitations.push('inaccessible_frames');
  if (stats.possibleVirtualization) limitations.push('possible_virtualization');
  if (stats.shadowRoots) limitations.push('shadow_text_unrepresented');
  if (omittedFields) limitations.push('fields_limit');
  return { text: output, content: { schema_version: 1, source_utf16_units: Math.min(0xffff_ffff, sourceUnits),
    observed_utf16_units: text.length, selected_utf16_units: output.length,
    selection: requested ? 'requested_evidence' : ranked.some(chunk => chunk.score > 0) && output !== text ? 'task_relevance' : 'prefix',
    document_sha256: createHash('sha256').update(text).digest('hex'), query_sha256: createHash('sha256').update(normalize(query)).digest('hex'),
    limitations, omitted_fields: omittedFields } };
}

export function validatePageContent(value: PageContentEvidence, text: string): void {
  const fields = ['schema_version', 'source_utf16_units', 'observed_utf16_units', 'selected_utf16_units', 'selection',
    'document_sha256', 'query_sha256', 'limitations', 'omitted_fields'];
  const limits = ['text_limit', 'selection_limit', 'inaccessible_frames', 'possible_virtualization', 'shadow_text_unrepresented', 'fields_limit'];
  const uint = (n: unknown): boolean => Number.isSafeInteger(n) && Number(n) >= 0 && Number(n) <= 0xffff_ffff;
  if (value && Object.hasOwn(value, 'viewport')) {
    fields.push('viewport');
    const view = value.viewport;
    if (!view || Object.keys(view).length !== 3 || ![view.offset_y, view.height, view.document_height].every(uint) ||
        view.height === 0 || view.offset_y > view.document_height || value.window?.status !== 'consistent') {
      throw new Error('Invalid observed viewport');
    }
  }
  if (value && Object.hasOwn(value, 'structure')) fields.push('structure');
  if (value && Object.hasOwn(value, 'window')) fields.push('window');
  if (value && Object.hasOwn(value, 'control_facts')) fields.push('control_facts');
  if (value && Object.hasOwn(value, 'native_zoom_baseline')) fields.push('native_zoom_baseline');
  if (value && Object.hasOwn(value, 'native_tabs_baseline')) fields.push('native_tabs_baseline');
  if (!value || Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value, key)) ||
      value.schema_version !== 1 || !['source_utf16_units', 'observed_utf16_units', 'selected_utf16_units', 'omitted_fields'].every(key => uint(value[key as keyof PageContentEvidence])) ||
      value.source_utf16_units < value.observed_utf16_units || value.observed_utf16_units > 2_000_000 ||
      value.observed_utf16_units < value.selected_utf16_units || value.selected_utf16_units !== text.length ||
      !['prefix', 'task_relevance', 'requested_evidence'].includes(value.selection) ||
      !/^[a-f\d]{64}$/.test(value.document_sha256) || !/^[a-f\d]{64}$/.test(value.query_sha256) ||
      !Array.isArray(value.limitations) || value.limitations.length > 6 || new Set(value.limitations).size !== value.limitations.length ||
      value.limitations.some(limit => !limits.includes(limit)) ||
      value.limitations.includes('text_limit') !== (value.source_utf16_units > value.observed_utf16_units) ||
      value.limitations.includes('selection_limit') !== (value.selected_utf16_units < value.observed_utf16_units) ||
      value.limitations.includes('fields_limit') !== (value.omitted_fields > 0)) throw new Error('Invalid rendered page content provenance');
  if (Object.hasOwn(value, 'window')) validateObservationWindow(value.window!);
  if (Object.hasOwn(value, 'native_tabs_baseline')) {
    const tabs = value.native_tabs_baseline;
    if (!tabs || typeof tabs !== 'object' || Array.isArray(tabs) || Object.keys(tabs).length !== 2 ||
        !Object.hasOwn(tabs, 'tab_ids') || !Object.hasOwn(tabs, 'active_tab_id') || value.window?.status !== 'consistent' ||
        !Array.isArray(tabs.tab_ids) || tabs.tab_ids.length > 128 ||
        // Control characters are deliberately rejected in tab identities.
        // eslint-disable-next-line no-control-regex
        tabs.tab_ids.some(id => typeof id !== 'string' || !id.trim() || Buffer.byteLength(id, 'utf8') > 128 || /[\u0000-\u001f\u007f-\u009f]/u.test(id)) ||
        new Set(tabs.tab_ids).size !== tabs.tab_ids.length || typeof tabs.active_tab_id !== 'string' || !tabs.tab_ids.includes(tabs.active_tab_id)) throw new Error('Invalid scoped native tabs baseline');
  }
  if (Object.hasOwn(value, 'native_zoom_baseline')) {
    const zoom = value.native_zoom_baseline;
    if (!zoom || typeof zoom !== 'object' || Array.isArray(zoom) || Object.keys(zoom).length !== 2 ||
        !Object.hasOwn(zoom, 'factor') || !Object.hasOwn(zoom, 'default_factor') || value.window?.status !== 'consistent' ||
        ![zoom.factor, zoom.default_factor].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0.25 && n <= 5)) throw new Error('Invalid scoped native zoom baseline');
  }
  if (Object.hasOwn(value, 'control_facts')) validateControlFacts(value.control_facts!, value.window);
  if (Object.hasOwn(value, 'structure')) {
    validatePageStructure(value.structure!, value.document_sha256);
    if (value.structure!.status === 'available' && value.window && value.window.capture_epoch !== value.structure!.capture_epoch) throw new Error('Structure is outside the observation acquisition window');
  }
}

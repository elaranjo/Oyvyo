import type { ConversationSource } from '../agents/intent_assessment';
import { selectPageContent } from './agent_page_content';

/** Owned by one task's in-memory checkpoint. A URL by itself is never evidence of a read. */
export interface SourceReading extends ConversationSource {
  observed?: { url: string; title: string; text: string; partial: boolean };
}

// Preserve only bounded contiguous fragments, in memory, never in the model or
// checkpoint payload. A projected excerpt can join distant parts of a page.
const observedAnchors = new WeakMap<NonNullable<SourceReading['observed']>, readonly string[]>();
function contiguousAnchors(selected: string, original: string | undefined): string[] {
  if (!original || !selected) return [];
  if (original.includes(selected)) return [selected];
  const parts = selected.split('\n\n');
  if (parts.length > 128) return [];
  const result: string[] = [];
  for (const part of parts) {
    if (!part || !original.includes(part)) continue;
    const prior = result.at(-1);
    const joined = prior === undefined ? '' : `${prior}\n\n${part}`;
    if (prior !== undefined && original.includes(joined)) result[result.length - 1] = joined;
    else result.push(part);
  }
  return result;
}
export function sourceReadingAnchors(reading: SourceReading): readonly string[] {
  return reading.observed ? observedAnchors.get(reading.observed) ?? [] : [];
}

export function recordSourceReading(readings: SourceReading[], document: ConversationSource & { text: string },
  query: string, partial: boolean, redirectedFrom?: string, originalText?: string) {
  const matching = readings.filter(source => source.url === document.url || source.url === redirectedFrom);
  if (!matching.length) return;
  // Divide a bounded model context among the sources requested by this task.
  const selected = selectPageContent(document.text, query, {}, true, 0, Math.min(12000, Math.floor(96000 / readings.length)));
  for (const source of matching) {
    source.observed = selected.text.trim() ? { url: document.url, title: document.title, text: selected.text,
      partial: partial || selected.text !== document.text } : undefined;
    if (source.observed) observedAnchors.set(source.observed, contiguousAnchors(selected.text, originalText ?? (partial ? undefined : document.text)));
  }
}

export function sourceReadingProblem(readings: SourceReading[], citations: unknown): string | undefined {
  if (!readings.length) return;
  const missing = readings.find(reading => !reading.observed || sourceReadingAnchors(reading).length === 0);
  if (missing) return 'Read the selected document at ' + missing.url;
  if (!Array.isArray(citations) || citations.length !== readings.length) return 'Supply one supporting excerpt from each observed source.';
  for (const [index, reading] of readings.entries()) {
    const citation = citations.find(item => item?.id === index + 1);
    if (typeof citation?.quote !== 'string' || !citation.quote.trim() || !reading.observed?.text.includes(citation.quote.trim()) ||
        !sourceReadingAnchors(reading).some(fragment => fragment.includes(citation.quote.trim()))) {
      return 'Use an exact supporting excerpt from source ' + (index + 1) + '.';
    }
  }
}

import type { ConversationSource } from '../agents/intent_assessment';
import { selectPageContent } from './agent_page_content';

/** Owned by one task's in-memory checkpoint. A URL by itself is never evidence of a read. */
export interface SourceReading extends ConversationSource {
  observed?: { url: string; title: string; text: string; partial: boolean };
}

export function recordSourceReading(readings: SourceReading[], document: ConversationSource & { text: string },
  query: string, partial: boolean, redirectedFrom?: string) {
  const matching = readings.filter(source => source.url === document.url || source.url === redirectedFrom);
  if (!matching.length) return;
  // Divide a bounded model context among the sources requested by this task.
  const selected = selectPageContent(document.text, query, {}, true, 0, Math.min(12000, Math.floor(96000 / readings.length)));
  for (const source of matching) {
    source.observed = selected.text.trim() ? { url: document.url, title: document.title, text: selected.text,
      partial: partial || selected.text !== document.text } : undefined;
  }
}

export function sourceReadingProblem(readings: SourceReading[], citations: unknown): string | undefined {
  if (!readings.length) return;
  const missing = readings.find(reading => !reading.observed);
  if (missing) return 'Read the selected document at ' + missing.url;
  if (!Array.isArray(citations) || citations.length !== readings.length) return 'Supply one supporting excerpt from each observed source.';
  for (const [index, reading] of readings.entries()) {
    const citation = citations.find(item => item?.id === index + 1);
    if (typeof citation?.quote !== 'string' || !citation.quote.trim() || !reading.observed?.text.includes(citation.quote.trim())) {
      return 'Use an exact supporting excerpt from source ' + (index + 1) + '.';
    }
  }
}

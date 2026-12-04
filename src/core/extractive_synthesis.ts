/** Recognize consecutive complete source sentences. This cannot establish
 * whether surrounding context or other information is needed for the answer. */
export function isOrderedExtractiveSynthesis(answer: string, source: string): boolean {
  if (!answer.trim() || answer.length > 8000 || !source || source.length > 2_000_000 ||
      answer.includes('\0') || source.includes('\0')) return false;
  if (typeof Intl.Segmenter !== 'function') return false;
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  const requested: string[] = [];
  for (const item of segmenter.segment(answer)) {
    const sentence = item.segment.trim();
    if (sentence) requested.push(sentence);
    if (requested.length > 16) return false;
  }
  if (requested.length < 2) return false;
  let scanned = 0;
  const window: string[] = [];
  for (const item of segmenter.segment(source)) {
    if (++scanned > 16_384) return false;
    const sentence = item.segment.trim();
    if (!sentence) continue;
    window.push(sentence);
    if (window.length > requested.length) window.shift();
    if (window.length === requested.length && requested.every((sentence, index) => sentence === window[index])) return true;
  }
  return false;
}

/** Remove only an exact host source footer, enclosing quotes or per-line list
 * markers; the remainder must be consecutive source sentences or the exact
 * quoted source excerpt already required by the completion contract. */
export function normalizeExtractivePresentation(answer: string, source: string, identity?: { title: string; url: string }, quote?: string): string | undefined {
  if (!answer.trim() || answer.length > 8000 || answer.includes('\0')) return undefined;
  let candidate = answer.trim();
  if (identity && identity.title && identity.url && !/[\r\n\0]/u.test(identity.title) && !/[\r\n\0]/u.test(identity.url)) {
    for (const label of ['Fonte', 'Source']) {
      const footer = `\n${label}: ${identity.title} — ${identity.url}`;
      if (candidate.endsWith(footer)) { candidate = candidate.slice(0, -footer.length).trimEnd(); break; }
    }
  }
  const pairs = [['"', '"'], ['“', '”'], ['‘', '’'], ['«', '»']] as const;
  const pair = pairs.find(([open, close]) => candidate.startsWith(open) && candidate.endsWith(close) && candidate.length > open.length + close.length);
  if (pair) candidate = candidate.slice(pair[0].length, -pair[1].length).trim();
  const lines = candidate.split('\n');
  const content = lines.filter(line => line.trim());
  if (content.length >= 2 && content.every(line => /^\s*[-*•]\s+/u.test(line))) {
    candidate = lines.map(line => line.replace(/^\s*[-*•]\s+/u, '')).join('\n').trim();
  }
  const exactQuote = quote !== undefined && candidate === quote.trim() && candidate.length >= 3 && source.includes(candidate);
  return candidate !== answer.trim() && (exactQuote || isOrderedExtractiveSynthesis(candidate, source)) ? candidate : undefined;
}

/** Closed diagnostic only; it does not certify meaning or completeness. */
export function extractiveMismatchKind(answer: string, source: string): 'extractive_missing_sentence' | 'extractive_order_or_repetition' | 'extractive_gap' | 'extractive_diagnostic_unavailable' {
  if (!answer.trim() || answer.length > 8000 || !source || source.length > 2_000_000 ||
      answer.includes('\0') || source.includes('\0') || typeof Intl.Segmenter !== 'function') return 'extractive_diagnostic_unavailable';
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  const wanted: string[] = [];
  for (const item of segmenter.segment(answer)) {
    const sentence = item.segment.trim();
    if (sentence) wanted.push(sentence);
    if (wanted.length > 16) return 'extractive_diagnostic_unavailable';
  }
  if (wanted.length < 2) return 'extractive_diagnostic_unavailable';
  const found = new Set<string>();
  let scanned = 0, position = 0;
  for (const item of segmenter.segment(source)) {
    if (++scanned > 16_384) return 'extractive_diagnostic_unavailable';
    const sentence = item.segment.trim();
    if (!sentence) continue;
    found.add(sentence);
    if (sentence === wanted[position]) position++;
  }
  return position === wanted.length ? 'extractive_gap' : wanted.every(sentence => found.has(sentence)) ? 'extractive_order_or_repetition' : 'extractive_missing_sentence';
}

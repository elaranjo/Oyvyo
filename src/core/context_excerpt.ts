/** Host-only selection. Call after sanitization; query terms are data, not code. */
export function contextualExcerpt(text: string, query: string, budget: number): string {
  if (!Number.isSafeInteger(budget) || budget < 0) throw new Error('Invalid excerpt budget');
  const fit = (value: string, bytes: number): string => {
    if (value.length && /[\uD800-\uDBFF]/.test(value[value.length - 1])) value = value.slice(0, -1);
    if (Buffer.byteLength(value) <= bytes) return value;
    let low = 0, high = value.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (Buffer.byteLength(value.slice(0, middle)) <= bytes) low = middle;
      else high = middle - 1;
    }
    if (low && /[\uD800-\uDBFF]/.test(value[low - 1])) --low;
    return value.slice(0, low);
  };
  if (Buffer.byteLength(text) <= budget) return text;
  const normalize = (value: string): string => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = new Set((normalize(query).match(/[\p{L}\p{N}]{3,}/gu) ?? []).slice(0, 80));
  if (!words.size || budget < 64) return fit(text, budget);
  // Selection scans the already captured, sanitized source. A second prefix
  // would hide relevant evidence even when capture already contains it. The
  // output budget still applies to every candidate and the returned excerpt.
  const source = text;
  const lines = source.split(/\r?\n/);
  const marker = '\n…\n';
  const header = fit(lines.find(line => line.trim()) ?? '', Math.min(120, Math.floor(budget / 4)));
  const room = budget - Buffer.byteLength(header + marker);
  let best = '', score = 0;
  const consider = (value: string, complete = false) => {
    const candidate = fit(value, room);
    const tokens = new Set(normalize(candidate).match(/[\p{L}\p{N}]{3,}/gu) ?? []);
    if (!tokens.size) return;
    const rank = [...words].filter(word => tokens.has(word)).length;
    const weight = rank * 2 + (complete ? 1 : 0);
    if (rank > 0 && weight > score) { best = candidate; score = weight; }
  };
  // A complete table row/paragraph wins over a window that cuts its value.
  for (let index = 0; index < lines.length; index++) {
    if (!lines[index].trim()) continue;
    if (Buffer.byteLength(lines[index]) <= room) {
      consider(lines[index], true);
      const group = lines.slice(index, index + 3).join('\n');
      if (Buffer.byteLength(group) <= room) consider(group, true);
    }
    else {
      for (let start = 0; start < lines[index].length; start += Math.max(16, Math.floor(room / 8))) {
        if (/[\uDC00-\uDFFF]/.test(lines[index][start])) continue;
        const window = lines[index].slice(start, start + room);
        // Prefer an equally relevant suffix that reaches the source line end
        // intact over an earlier window that cuts off the fact's final value.
        consider(window, start + room >= lines[index].length && Buffer.byteLength(window) <= room);
      }
    }
  }
  return best && !source.startsWith(best) ? header + marker + best : fit(text, budget);
}

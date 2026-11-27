import { describe, expect, it, vi } from 'vitest';
import { readRenderedText } from '../core/rendered_text_reading';

describe('reading an ordered rendered snapshot', () => {
  it('gives the answer the entire short source, including its last paragraph', async () => {
    const text = 'observação '.repeat(800) + '\nConclusão do relatório.';
    const notes = vi.fn();
    expect(await readRenderedText(text, notes)).toEqual({ text, format: 'verbatim', units: text.length, passages: 1 });
    expect(notes).not.toHaveBeenCalled();
  });
  it('covers a multilingual source exactly once in order across byte boundaries', async () => {
    const text = ('linha 🦎 漢字 '.repeat(1300) + '\nfim\n').repeat(3);
    const seen: string[] = [];
    const reading = await readRenderedText(text, async passage => {
      expect(Buffer.byteLength(passage)).toBeLessThanOrEqual(24000);
      expect(passage).not.toContain('\uFFFD');
      seen.push(passage);
      return JSON.stringify({ quote: passage.trim().slice(0, 8), notes: 'Passagem ' + seen.length });
    });
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.join('')).toBe(text);
    expect(reading.passages).toBe(seen.length);
  });
  it('rejects unsupported notes before delivering a synthesis', async () => {
    await expect(readRenderedText('abc'.repeat(10000), async () => JSON.stringify({ notes: 'missing', quote: 'absent' }))).rejects.toThrow();
  });
});

it('accepts a quote outside the action preview only with a supplied reading and native page evidence', async () => {
  const { completionQuoteSource, verificationPageContext } = await import('../core/verification_evidence');
  const text = 'intro '.repeat(2000) + 'The final independent finding.';
  const page = { url: 'https://example.org/report', title: 'Report', text, fields: [], width: 600, height: 600, scrollY: 0, scrollHeight: 900 };
  const quote = 'The final independent finding.';
  expect(verificationPageContext(page).text).not.toContain(quote);
  expect(completionQuoteSource(page, quote)).toBeUndefined();
  expect(completionQuoteSource(page, quote, false, '', undefined, text)).toBe('page_text');
  expect(completionQuoteSource({ ...page, text: 'different document' }, quote, false, '', undefined, text)).toBeUndefined();
});

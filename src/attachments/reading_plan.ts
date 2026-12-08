import { readAttachmentPdf } from '../core/agent_pdf';
import { attachmentLimits, AttachmentError } from './limits';
import type { ReadingNeed } from './route';
import type { AttachmentFile } from './store';

export interface FileReadingIntent {
  pages: number[];
  visual: boolean;
  visual_pages: number[];
}

const pageNumbersSchema = { type: 'array', items: { type: 'integer', minimum: 1 }, maxItems: 32 };

export const fileReadingIntentsSchema = {
  type: 'array',
  maxItems: attachmentLimits.count,
  items: {
    type: 'object',
    additionalProperties: false,
    properties: {
      pages: pageNumbersSchema,
      visual: { type: 'boolean' },
      visual_pages: pageNumbersSchema
    },
    required: ['pages', 'visual', 'visual_pages']
  }
};

function validPages(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length <= 32 &&
    value.every((page) => Number.isSafeInteger(page) && page > 0) &&
    new Set(value).size === value.length
  );
}

export function isFileReadingIntent(value: unknown): value is FileReadingIntent {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<FileReadingIntent>;
  return (
    typeof item.visual === 'boolean' &&
    validPages(item.pages) &&
    validPages(item.visual_pages) &&
    item.visual_pages.every((page) => !item.pages!.length || item.pages!.includes(page))
  );
}

interface ReadingSegment {
  sourceId: string;
  mode: ReadingNeed;
  pages?: number[];
}

export async function planFileReading(
  file: AttachmentFile,
  intent: FileReadingIntent,
  turn: AbortSignal
): Promise<{ segments: ReadingSegment[]; partial: boolean }> {
  const signal = AbortSignal.any([turn, file.lifetime.signal]);
  signal.throwIfAborted();
  const { kind, id: sourceId } = file.info;
  if (kind !== 'pdf') {
    return { segments: [{ sourceId, mode: kind === 'text' ? 'text' : 'visual' }], partial: false };
  }

  const requested = intent.pages.length ? intent.pages : undefined;
  const pdf = await readAttachmentPdf(file.data, { pages: requested }, signal);
  signal.throwIfAborted();
  if (pdf.status !== 'read') throw new AttachmentError('PDF_' + pdf.status.toUpperCase());
  const byMode = new Map<ReadingNeed, number[]>();
  for (const page of pdf.pages) {
    const mode =
      intent.visual || intent.visual_pages.includes(page.number) || !page.text.trim() ? 'visual' : 'text';
    const numbers = byMode.get(mode) ?? [];
    numbers.push(page.number);
    byMode.set(mode, numbers);
  }
  return {
    segments: Array.from(byMode, ([mode, pages]) => ({ sourceId, mode, pages })),
    partial: pdf.pages.length < (requested?.length ?? pdf.pageCount)
  };
}

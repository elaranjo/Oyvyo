import { expect, it, vi } from 'vitest';
import { isFileReadingIntent, planFileReading } from '../attachments/reading_plan';
import { readAttachmentPdf } from '../core/agent_pdf';
import type { AttachmentFile } from '../attachments/store';

vi.mock('../core/agent_pdf', () => ({ readAttachmentPdf: vi.fn() }));
function source(kind: AttachmentFile['info']['kind']): AttachmentFile {
  return {
    info: { id: 'source-' + kind, kind, name: 'fixture', size: 1, mode: 'text' },
    data: Buffer.from('x'),
    lifetime: new AbortController()
  };
}
const signal = new AbortController().signal;
const content = { pages: [], visual_pages: [], visual: false };

it.each(['text', 'png', 'jpeg'] as const)('chooses the representation of %s independently', async (kind) => {
  const file = source(kind);
  expect(await planFileReading(file, content, signal)).toEqual({
    partial: false,
    segments: [{ sourceId: file.info.id, mode: kind === 'text' ? 'text' : 'visual' }]
  });
});

it('separates searchable text, a chart with a caption, and a scanned page in one PDF', async () => {
  const pages = ['Ficha de inscrição', 'Gráfico 2025', ''].map((text, i) => ({
    number: i + 1,
    text,
    partial: false
  }));
  vi.mocked(readAttachmentPdf).mockImplementation(async (_data, options) => ({
    status: 'read',
    pageCount: 3,
    partial: Boolean(options?.pages),
    pages: pages.filter((p) => !options?.pages || options.pages.includes(p.number))
  }));
  const file = source('pdf');
  expect(await planFileReading(file, { ...content, visual_pages: [2] }, signal)).toEqual({
    partial: false,
    segments: [
      { sourceId: file.info.id, mode: 'text', pages: [1] },
      { sourceId: file.info.id, mode: 'visual', pages: [2, 3] }
    ]
  });
  expect((await planFileReading(file, { ...content, pages: [2] }, signal)).segments).toEqual([
    { sourceId: file.info.id, mode: 'text', pages: [2] }
  ]);
  vi.mocked(readAttachmentPdf).mockResolvedValue({
    status: 'read',
    pages: pages.slice(0, 1),
    partial: true,
    pageCount: 3
  });
  expect((await planFileReading(file, content, signal)).partial).toBe(true);
});

it('rejects invalid or unrelated page selections from the classifier', () => {
  expect(isFileReadingIntent({ ...content, pages: [1], visual_pages: [2] })).toBe(false);
  expect(isFileReadingIntent({ ...content, pages: [0] })).toBe(false);
  expect(isFileReadingIntent({ ...content, pages: [2, 2] })).toBe(false);
});

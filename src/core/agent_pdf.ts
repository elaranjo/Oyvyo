import { attachmentLimits } from '../attachments/limits';
import path from 'node:path';
import { redactAgentText } from '../security/agent_context_privacy';

export type PdfRead = { status: 'read'; text: string; title: string; partial: boolean; auditText?: string; containsImages?: boolean } |
  { status: 'no_text' | 'encrypted' | 'form' | 'active_content' | 'too_large' | 'unavailable' };

/** Decode only the resource delivered by Chromium for the leased main document. */
export async function decodePdf(content: string, options: { auditExport?: boolean } = {}): Promise<PdfRead> {
  if (content.length > Math.ceil(32 * 1024 * 1024 / 3) * 4) return { status: 'too_large' };
  if (!Buffer.from(content.slice(0, 1400), 'base64').includes('%PDF-')) return { status: 'unavailable' };
  return runLocalReader('readDocumentText', [content, options], { status: 'unavailable' } as PdfRead);
}

export function validateAttachmentImage(data: Buffer, kind: 'png' | 'jpeg', deadline: number): Promise<boolean> {
  return runLocalReader('validateAttachmentImage', [data.toString('base64'), 'image/' + kind, attachmentLimits.pixels],
    false, deadline - Date.now());
}

export type AttachmentPdfRead = {
  status: 'read'; pageCount: number; partial: boolean;
  pages: Array<{ number: number; text: string; partial: boolean; png?: string }>;
} | { status: 'page_unavailable' | 'too_large' | 'encrypted' | 'unavailable' };

export function readAttachmentPdf(data: Buffer, options: { pages?: number[]; render?: boolean } = {},
  signal?: AbortSignal): Promise<AttachmentPdfRead> {
  const { pages, render = false } = options;
  if (data.length > attachmentLimits.fileBytes) return Promise.resolve({ status: 'too_large' });
  if ((render && !pages?.length) || (pages && (pages.length === 0 || pages.length > attachmentLimits.pdfPages ||
    new Set(pages).size !== pages.length || pages.some(page => !Number.isSafeInteger(page) || page < 1 || page > attachmentLimits.pdfPages)))) {
    return Promise.resolve({ status: 'page_unavailable' });
  }
  const limits = { pages, render, pageLimit: attachmentLimits.pdfPages, textLimit: attachmentLimits.pdfTextUnits,
    pixelLimit: 2_000_000, imageBytes: attachmentLimits.fileBytes };
  return runLocalReader('readAttachmentPdf', [data.toString('base64'), limits],
    { status: 'unavailable' } as AttachmentPdfRead, attachmentLimits.preparationMs, signal);
}

export function prepareAttachmentPng(data: Buffer, kind: 'png' | 'jpeg', signal: AbortSignal): Promise<string | null> {
  return runLocalReader('prepareAttachmentPng', [data.toString('base64'), 'image/' + kind, attachmentLimits.pixels, 4 * 1024 * 1024],
    null as string | null, attachmentLimits.preparationMs, signal);
}

async function runLocalReader<T>(method: 'readDocumentText' | 'validateAttachmentImage' | 'readAttachmentPdf' | 'prepareAttachmentPng', args: unknown[], fallback: T,
  timeoutMs: number = attachmentLimits.preparationMs, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted || timeoutMs <= 0) return fallback;
  const { WebContentsView } = await import('electron');
  const view = new WebContentsView({ webPreferences: {
    sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false,
    partition: 'oyvyo-local-document-reader',
  } });
  const wc = view.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', event => event.preventDefault());
  const read = async (): Promise<T> => {
    await wc.loadFile(path.join(__dirname, '../pdf_reader/index.html'));
    return wc.executeJavaScript('globalThis.' + method + '(...' + JSON.stringify(args) + ')');
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([read(), new Promise<T>(resolve => {
      onAbort = () => resolve(fallback);
      timer = setTimeout(onAbort, timeoutMs);
      if (signal?.aborted) onAbort();
      else signal?.addEventListener('abort', onAbort, { once: true });
    })]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener('abort', onAbort);
    if (!wc.isDestroyed()) wc.close();
  }
}

/**
 * Agent exports are checked after Chromium has generated the actual PDF and
 * before any destination is written. Unknown, partial, image-bearing, or
 * credential-like output fails closed; manual exports keep their existing UX.
 */
export async function isAgentPdfExportArtifactSafe(content: Buffer): Promise<boolean> {
  if (!Buffer.isBuffer(content) || content.length < 8 || content.length > 32 * 1024 * 1024 ||
      content.subarray(0, 5).toString('ascii') !== '%PDF-') return false;
  const read = await decodePdf(content.toString('base64'), { auditExport: true });
  return agentPdfReadbackIsSafe(read);
}

export function agentPdfReadbackIsSafe(read: PdfRead): boolean {
  if (read.status !== 'read' || read.partial || read.containsImages !== false) return false;
  const inspected = `${read.text}\n${read.auditText ?? ''}`;
  return Boolean(inspected.trim()) && redactAgentText(inspected) === inspected;
}

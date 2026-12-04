import path from 'node:path';
import { redactAgentText } from '../security/agent_context_privacy';

export type PdfRead = { status: 'read'; text: string; title: string; partial: boolean; auditText?: string; containsImages?: boolean } |
  { status: 'no_text' | 'encrypted' | 'form' | 'active_content' | 'too_large' | 'unavailable' };

/** Decode only the resource delivered by Chromium for the leased main document. */
export async function decodePdf(content: string, options: { auditExport?: boolean } = {}): Promise<PdfRead> {
  if (content.length > Math.ceil(32 * 1024 * 1024 / 3) * 4) return { status: 'too_large' };
  if (!Buffer.from(content.slice(0, 1400), 'base64').includes('%PDF-')) return { status: 'unavailable' };
  const { WebContentsView } = await import('electron');
  const view = new WebContentsView({ webPreferences: {
    sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false,
    partition: 'oyvyo-local-document-reader',
  } });
  const wc = view.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', event => event.preventDefault());
  const read = async (): Promise<PdfRead> => {
    await wc.loadFile(path.join(__dirname, '../pdf_reader/index.html'));
    return wc.executeJavaScript('globalThis.readDocumentText(' + JSON.stringify(content) + ',' + JSON.stringify(options) + ')');
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([read(), new Promise<PdfRead>(resolve => {
      timer = setTimeout(() => resolve({ status: 'unavailable' }), 20000);
    })]);
  } catch {
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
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

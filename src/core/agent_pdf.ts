import path from 'node:path';

export type PdfRead = { status: 'read'; text: string; title: string; partial: boolean } |
  { status: 'no_text' | 'encrypted' | 'form' | 'too_large' | 'unavailable' };

/** Decode only the resource delivered by Chromium for the leased main document. */
export async function decodePdf(content: string): Promise<PdfRead> {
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
    return wc.executeJavaScript('globalThis.readDocumentText(' + JSON.stringify(content) + ')');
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

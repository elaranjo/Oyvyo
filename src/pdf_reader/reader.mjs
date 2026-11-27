import { getDocument } from './pdf.min.mjs';
import { WorkerMessageHandler } from './pdf.worker.min.mjs';

// The decoder already runs in a separate sandboxed Chromium process.
globalThis.pdfjsWorker = { WorkerMessageHandler };
globalThis.readDocumentText = async encoded => {
  const loading = getDocument({
    data: Uint8Array.fromBase64(encoded), isEvalSupported: false, enableXfa: false,
    disableFontFace: true, useSystemFonts: false, useWasm: false,
    cMapUrl: new URL('./cmaps/', import.meta.url).href, cMapPacked: true,
    standardFontDataUrl: new URL('./standard_fonts/', import.meta.url).href,
  });
  try {
    const doc = await loading.promise;
    const { info } = await doc.getMetadata();
    if (info.IsAcroFormPresent || info.IsXFAPresent) return { status: 'form' };
    const parts = [];
    let units = 0;
    const lastPage = Math.min(256, doc.numPages);
    let partial = lastPage < doc.numPages;
    for (let number = 1; number <= lastPage; number++) {
      const page = await doc.getPage(number);
      const reader = page.streamTextContent().getReader();
      try {
        while (units < 480000) {
          const chunk = await reader.read();
          if (chunk.done) break;
          for (const item of chunk.value.items) {
            if (typeof item.str !== 'string') continue;
            const value = item.str + (item.hasEOL ? '\n' : ' ');
            const remaining = 480000 - units;
            if (value.length > remaining) partial = true;
            const part = value.slice(0, remaining);
            parts.push(part);
            units += part.length;
            if (units === 480000) break;
          }
        }
      } finally {
        await reader.cancel();
        page.cleanup();
      }
      if (units === 480000) { partial = true; break; }
      parts.push('\n');
      units++;
      if (units === 480000) { partial = number < doc.numPages; break; }
    }
    const text = parts.join('').replace(/[^\S\n]+/gu, ' ').replace(/ *\n */g, '\n').trim();
    if (!text) return { status: 'no_text' };
    // Outlined lettering can paint the same cover title several times.
    const coverLine = text.split('\n', 1)[0];
    const title = (typeof info.Title === 'string' && info.Title.trim()) || coverLine.replace(/^(.+?)(?: \1)+$/u, '$1');
    return { status: 'read', text, title: title.slice(0, 256), partial };
  } catch (error) {
    return { status: error.name === 'PasswordException' ? 'encrypted' : 'unavailable' };
  } finally {
    await loading.destroy();
  }
};

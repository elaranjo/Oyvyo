import { getDocument, OPS } from './pdf.min.mjs';
import { WorkerMessageHandler } from './pdf.worker.min.mjs';
import { inspectPdfCatalogSecurity, inspectPdfPageSecurity } from './active_content.mjs';

// The decoder already runs in a separate sandboxed Chromium process.
globalThis.pdfjsWorker = { WorkerMessageHandler };
globalThis.readDocumentText = async (encoded, options = {}) => {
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
    const auditParts = [];
    let containsImages = false;
    let units = 0;
    const lastPage = Math.min(256, doc.numPages);
    let partial = lastPage < doc.numPages;
    if (options.auditExport) {
      // Page destinations are passive; every action, attachment or unknown
      // catalog shape fails closed before a path is written to disk.
      if (!await inspectPdfCatalogSecurity(doc)) return { status: 'active_content' };
      const metadata = await doc.getMetadata();
      auditParts.push(JSON.stringify(metadata.info || {}));
      const rawMetadata = metadata.metadata?.getRaw?.();
      if (typeof rawMetadata === 'string') auditParts.push(rawMetadata);
    }
    for (let number = 1; number <= lastPage; number++) {
      const page = await doc.getPage(number);
      if (options.auditExport) {
        const pageSecurity = await inspectPdfPageSecurity(page);
        if (!pageSecurity.safe) {
          page.cleanup();
          return { status: 'active_content' };
        }
        const imageOperators = new Set([
          OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageXObject,
          OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup, OPS.paintImageXObjectRepeat,
          OPS.paintImageMaskXObjectRepeat, OPS.paintSolidColorImageMask,
        ]);
        const operators = await page.getOperatorList();
        if (operators.fnArray.some(operation => imageOperators.has(operation))) containsImages = true;
        const annotations = pageSecurity.annotations;
        for (const annotation of annotations) {
          auditParts.push(JSON.stringify({ title: annotation.title, contents: annotation.contents, url: annotation.url,
            fieldName: annotation.fieldName, fieldValue: annotation.fieldValue, alternativeText: annotation.alternativeText }));
        }
      }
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
    const auditText = auditParts.join('\n');
    if (auditText.length > 480000) partial = true;
    return { status: 'read', text, title: title.slice(0, 256), partial,
      ...(options.auditExport ? { auditText: auditText.slice(0, 480000), containsImages } : {}) };
  } catch (error) {
    return { status: error.name === 'PasswordException' ? 'encrypted' : 'unavailable' };
  } finally {
    await loading.destroy();
  }
};

import { getDocument, OPS } from './pdf.min.mjs';
import { WorkerMessageHandler } from './pdf.worker.min.mjs';
import { inspectPdfCatalogSecurity, inspectPdfPageSecurity } from './active_content.mjs';

// The decoder already runs in a separate sandboxed Chromium process.
globalThis.pdfjsWorker = { WorkerMessageHandler };
function openLocalPdf(encoded) {
  return getDocument({
    data: Uint8Array.fromBase64(encoded), isEvalSupported: false, enableXfa: false,
    disableFontFace: true, useSystemFonts: false, useWasm: false,
    cMapUrl: new URL('./cmaps/', import.meta.url).href, cMapPacked: true,
    standardFontDataUrl: new URL('./standard_fonts/', import.meta.url).href,
  });
}

globalThis.readDocumentText = async (encoded, options = {}) => {
  const loading = openLocalPdf(encoded);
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

globalThis.validateAttachmentImage = async (encoded, type, maxPixels) => {
  const bytes = Uint8Array.fromBase64(encoded);
  const bitmap = await createImageBitmap(new Blob([bytes], { type }));
  try {
    return bitmap.width > 0 && bitmap.height > 0 && bitmap.width * bitmap.height <= maxPixels;
  } finally {
    bitmap.close();
  }
};

async function extractAttachmentPageText(page, remaining) {
  const reader = page.streamTextContent().getReader();
  const parts = [];
  let used = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return { text: parts.join('').trim(), partial: false, used };
      for (const item of chunk.value.items) {
        if (typeof item.str !== 'string' || !item.str) continue;
        const fragment = item.str + (item.hasEOL ? '\n' : ' ');
        const available = remaining - used;
        parts.push(fragment.slice(0, available));
        used += Math.min(available, fragment.length);
        if (fragment.length > available) return { text: parts.join('').trim(), partial: true, used };
      }
    }
  } finally {
    await reader.cancel();
  }
}

async function renderAttachmentPage(page, maxPixels) {
  const original = page.getViewport({ scale: 1 });
  const scale = Math.min(2, Math.sqrt(maxPixels / (original.width * original.height)),
    4096 / Math.max(original.width, original.height));
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid page dimensions');
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  try {
    await page.render({ canvas, viewport, intent: 'print', annotationMode: 0 }).promise;
    return canvas.toDataURL('image/png').slice('data:image/png;base64,'.length);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

globalThis.readAttachmentPdf = async (encoded, options) => {
  const loading = openLocalPdf(encoded);
  try {
    const doc = await loading.promise;
    const last = Math.min(doc.numPages, options.pageLimit);
    const numbers = options.pages ?? Array.from({ length: last }, (_, i) => i + 1);
    if (numbers.some(n => n < 1 || n > last)) return { status: 'page_unavailable' };
    const pages = [];
    let remaining = options.textLimit;
    let imageBytes = 0;
    for (const number of numbers) {
      const page = await doc.getPage(number);
      try {
        const { text, used, partial } = await extractAttachmentPageText(page, remaining);
        remaining -= used;
        const record = { number, text, partial };
        if (options.render) {
          const png = await renderAttachmentPage(page, options.pixelLimit);
          imageBytes += Math.ceil(png.length * 3 / 4);
          if (imageBytes > options.imageBytes) return { status: 'too_large' };
          record.png = png;
        }
        pages.push(record);
        if (remaining === 0 && !options.render) break;
      } finally {
        page.cleanup();
      }
    }
    return { status: 'read', pageCount: doc.numPages, pages,
      partial: pages.length !== doc.numPages || pages.some(p => p.partial) };
  } catch (error) {
    return { status: error.name === 'PasswordException' ? 'encrypted' : 'unavailable' };
  } finally {
    await loading.destroy();
  }
};

globalThis.prepareAttachmentPng = async (encoded, type, pixelLimit, wireLimit) => {
  const image = await createImageBitmap(new Blob([Uint8Array.fromBase64(encoded)], { type }));
  const canvas = document.createElement('canvas');
  try {
    if (image.width * image.height > pixelLimit) return null;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    const png = canvas.toDataURL('image/png').slice('data:image/png;base64,'.length);
    return png.length <= wireLimit ? png : null;
  } finally {
    image.close();
    canvas.width = canvas.height = 0;
  }
};

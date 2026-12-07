import { extname } from 'node:path';
import { AttachmentError, attachmentLimits } from './limits';
import type { AttachmentKind } from './contracts';

export function checkPixels(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new AttachmentError('INVALID_IMAGE');
  }
  if (width * height > attachmentLimits.pixels) throw new AttachmentError('IMAGE_TOO_LARGE');
}

// Inspect dimensions before allowing Chromium to allocate the decoded bitmap.
function checkJpegDimensions(data: Buffer): void {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8 || data.readUInt16BE(data.length - 2) !== 0xffd9) {
    throw new AttachmentError('INVALID_IMAGE');
  }
  for (let offset = 2; offset + 4 <= data.length;) {
    if (data[offset++] !== 0xff) break;
    while (data[offset] === 0xff) offset++;
    const marker = data[offset++];
    if (marker === 0xda || offset + 2 > data.length) break;
    const length = data.readUInt16BE(offset);
    if (length < 2 || offset + length > data.length) break;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8) break;
      checkPixels(data.readUInt16BE(offset + 5), data.readUInt16BE(offset + 3));
      return;
    }
    offset += length;
  }
  throw new AttachmentError('INVALID_IMAGE');
}

export function inspectAttachment(name: string, data: Buffer): AttachmentKind {
  const extension = extname(name).toLowerCase();
  if (extension === '.png') {
    if (
      data.length < 45 ||
      data.subarray(0, 16).toString('hex') !== '89504e470d0a1a0a0000000d49484452' ||
      data.subarray(-12).toString('hex') !== '0000000049454e44ae426082'
    )
      throw new AttachmentError('INVALID_IMAGE');
    checkPixels(data.readUInt32BE(16), data.readUInt32BE(20));
    return 'png';
  }
  if (extension === '.jpg' || extension === '.jpeg') {
    checkJpegDimensions(data);
    return 'jpeg';
  }
  const pdfHeader = /^%PDF-\d\.\d/.test(data.subarray(0, 8).toString('latin1'));
  if (extension === '.pdf') {
    if (!pdfHeader) throw new AttachmentError('INVALID_PDF');
    return 'pdf';
  }
  if (!['.txt', '.md', '.csv'].includes(extension)) throw new AttachmentError('UNSUPPORTED_FORMAT');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw new AttachmentError('INVALID_TEXT');
  }
  if (pdfHeader || /[\u0000-\u0008\u000e-\u001f]/u.test(text) || !text.trim())
    throw new AttachmentError('INVALID_TEXT');
  return 'text';
}

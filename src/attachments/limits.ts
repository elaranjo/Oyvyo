// Limits apply to decoded content as well as the bytes selected from disk.
export const attachmentLimits = Object.freeze({
  count: 8,
  fileBytes: 16 * 1024 * 1024,
  conversationBytes: 32 * 1024 * 1024,
  preparationMs: 20_000,
  pixels: 16_000_000,
  pdfPages: 256,
  partsPerTurnPerFile: 32,
  pdfTextUnits: 480_000
});

export class AttachmentError extends Error {}

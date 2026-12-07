import { expect, it } from 'vitest';
import { inspectAttachment, checkPixels } from '../attachments/format';
import { attachmentLimits } from '../attachments/limits';

it('accepts valid UTF-8 and rejects binary, mislabeled, and unsupported sources', () => {
  expect(inspectAttachment('cadastro.MD', Buffer.from('João – inscrição'))).toBe('text');
  expect(() => inspectAttachment('raw.csv', Buffer.from([0xc0, 0xc0]))).toThrow('INVALID_TEXT');
  expect(() => inspectAttachment('fake.txt', Buffer.from('%PDF-1.7'))).toThrow('INVALID_TEXT');
  expect(() => inspectAttachment('fake.pdf', Buffer.from('plain'))).toThrow('INVALID_PDF');
  expect(() => inspectAttachment('fake.jpeg', Buffer.from('plain'))).toThrow('INVALID_IMAGE');
  expect(() => inspectAttachment('fake.png', Buffer.from('plain'))).toThrow('INVALID_IMAGE');
  expect(() => inspectAttachment('bundle.zip', Buffer.from('plain'))).toThrow('UNSUPPORTED_FORMAT');
});

it('enforces the pixel budget before decoding', () => {
  expect(() => checkPixels(1, attachmentLimits.pixels - 1)).not.toThrow();
  expect(() => checkPixels(4000, 4000)).not.toThrow();
  expect(() => checkPixels(1, attachmentLimits.pixels + 1)).toThrow('IMAGE_TOO_LARGE');
});

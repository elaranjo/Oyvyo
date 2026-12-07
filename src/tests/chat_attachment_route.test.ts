import { describe, expect, it, vi } from 'vitest';
import { providerModelFingerprint } from '../core/rust_sidecar_client';
import type { AttachmentCapability, AttachmentDestination } from '../attachments/contracts';
import type { AttachmentFile } from '../attachments/store';
import { routeAttachment } from '../attachments/route';
import { readAttachmentPdf } from '../core/agent_pdf';

vi.mock('../core/agent_pdf', () => ({ readAttachmentPdf: vi.fn(), prepareAttachmentPng: vi.fn() }));
const dest: AttachmentDestination = { provider: 'ollama', model: 'fixture', profile_id: 'p', revision: '1' };
const file = (kind: AttachmentFile['info']['kind'], text = 'Ficha'): AttachmentFile => ({
  info: {
    id: '68b0e1d6-bb24-41c4-a2f8-131159ec54e5',
    name: 'ficha',
    size: Buffer.byteLength(text),
    kind,
    mode: kind === 'text' || kind === 'pdf' ? 'text' : 'visual'
  },
  lifetime: new AbortController(),
  data: Buffer.from(text)
});
const options = { destination: dest, signal: new AbortController().signal };
const proof = (mode: AttachmentCapability['mode']): AttachmentCapability => ({
  mode,
  state: 'verified',
  profile_id: 'p',
  revision: '1',
  proof_id: 'a'.repeat(64),
  expires_at_ms: Date.now() + 60_000,
  reason: 'synthetic_probe_matched',
  fingerprint: providerModelFingerprint(dest.provider, dest.model)
});
async function collect<T>(parts: AsyncIterable<T>): Promise<T[]> {
  const list = [];
  for await (const part of parts) list.push(part);
  return list;
}

describe('attachment routing', () => {
  it('delivers bounded UTF-8 chunks without splitting a character', async () => {
    const value = 'ação😀'.repeat(2400);
    const route = await routeAttachment(file('text', value), 'text', [proof('text')], options);
    const parts = await collect(route.parts);
    expect(parts.every((part) => Buffer.byteLength(part.text!) <= 12 * 1024)).toBe(true);
    expect(parts.map((part) => part.text).join('')).toBe(value);
  });

  it('requires matching effective capabilities for the configuration and requested representation', async () => {
    await expect(routeAttachment(file('pdf'), 'visual', [proof('text')], options)).rejects.toThrow(
      'VISUAL_CAPABILITY_REQUIRED'
    );
    await expect(routeAttachment(file('png'), 'text', [proof('text')], options)).rejects.toThrow(
      'VISUAL_CAPABILITY_REQUIRED'
    );
    await expect(
      routeAttachment(file('text'), 'text', [proof('text')], {
        ...options,
        destination: { ...dest, model: 'changed' }
      })
    ).rejects.toThrow('TEXT_CAPABILITY_REQUIRED');
  });

  it('preserves original page numbers and reports a scanned page outside extracted text', async () => {
    vi.mocked(readAttachmentPdf).mockResolvedValue({
      status: 'read',
      partial: false,
      pageCount: 2,
      pages: [
        { number: 1, text: '', partial: false },
        { number: 2, text: 'Pedido AB19', partial: false }
      ]
    });
    const doc = file('pdf');
    const route = await routeAttachment(doc, 'text', [proof('text')], options);
    expect(await collect(route.parts)).toEqual([{ source_id: doc.info.id, page: 2, text: 'Pedido AB19' }]);
    expect(route.coverage.partial).toBe(true);
  });
});

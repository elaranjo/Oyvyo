import { it, expect, vi } from 'vitest';
import { authorizeAttachmentUse } from '../attachments/access';
import type { AttachmentCapability, AttachmentDestination } from '../attachments/contracts';
import {
  capabilityFailure,
  effectiveAttachmentCapability,
  readAuthorizedAttachment
} from '../attachments/runtime';
import type { AttachmentFile, ChatAttachmentStore } from '../attachments/store';
import { providerModelFingerprint } from '../core/rust_sidecar_client';

const destination: AttachmentDestination = {
  provider: 'ollama',
  endpoint: 'http://localhost:11434',
  model: 'reader',
  profile_id: 'p',
  revision: '1'
};
const cap = (): AttachmentCapability => ({
  mode: 'text',
  proof_id: 'a'.repeat(64),
  fingerprint: providerModelFingerprint('ollama', 'reader', destination.endpoint),
  state: 'verified',
  reason: 'synthetic_probe_matched',
  revision: '1',
  profile_id: 'p',
  expires_at_ms: Date.now() + 60_000
});

async function fixture() {
  const config = new AbortController();
  const file: AttachmentFile = {
    info: { id: 'file', name: 'ficha.txt', kind: 'text', mode: 'text', size: 13000 },
    lifetime: new AbortController(),
    data: Buffer.alloc(13000, 65)
  };
  const access = await authorizeAttachmentUse({
    scope: { windowId: 'w', profileId: 'p', partition: 'p', conversation: [] },
    store: { resolve: () => file } as unknown as ChatAttachmentStore,
    question: 'Qual é o dado?',
    ids: ['file'],
    destination,
    current: () => true,
    configSignal: config.signal,
    modeFor: () => 'text',
    confirm: async () => true
  });
  const client = {
    getAttachmentCapability: vi.fn(cap),
    probeAttachmentCapability: vi.fn(async () => cap()),
    readAttachmentPart: vi.fn(async () => 'result')
  };
  return { access, file, client, config };
}

it.each(['model change', 'endpoint change', 'file withdrawal'])(
  'blocks further dispatch after %s during a multi-part read',
  async (reason) => {
    const { access, file, config, client } = await fixture();
    const stream = readAuthorizedAttachment(client, access, access.uses[0], new AbortController().signal);
    expect((await stream.next()).value).toMatchObject({ text: 'result' });
    if (reason === 'file withdrawal') file.lifetime.abort();
    else config.abort();
    await expect(stream.next()).rejects.toThrow();
    expect(client.readAttachmentPart).toHaveBeenCalledTimes(1);
  }
);

it('rejects a late result when consent changes during dispatch', async () => {
  const { access, config, client } = await fixture();
  client.readAttachmentPart.mockImplementationOnce(async () => {
    config.abort();
    return 'stale';
  });
  const stream = readAuthorizedAttachment(client, access, access.uses[0], new AbortController().signal);
  await expect(stream.next()).rejects.toThrow();
});

it.each([
  ['provider request timed out', 'PROVIDER_TIMEOUT'],
  ['provider returned HTTP 401', 'PROVIDER_AUTHENTICATION']
])('keeps an inconclusive %s distinct from incompatible', async (message, expected) => {
  const { access, client } = await fixture();
  const uncached = {
    ...client,
    getAttachmentCapability: () => undefined,
    probeAttachmentCapability: vi.fn(async () => {
      throw new Error(message);
    })
  };
  await expect(
    effectiveAttachmentCapability(uncached, destination, 'text', access.signal, access.check)
  ).rejects.toThrow(expected);
  expect(capabilityFailure(new Error(message))).toBe(expected);
  expect(client.readAttachmentPart).not.toHaveBeenCalled();
});

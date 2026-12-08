import { expect, it, vi } from 'vitest';
import { AttachmentReaderDiscovery } from '../attachments/reader_discovery';
import type { AttachmentCapability, AttachmentDestination } from '../attachments/contracts';
import { providerModelFingerprint } from '../core/rust_sidecar_client';
const preferred: AttachmentDestination = {
  provider: 'ollama',
  endpoint: 'http://127.0.0.1:12345',
  profile_id: 'profile',
  revision: 'r1',
  model: 'default'
};
function cap(destination: AttachmentDestination, state: AttachmentCapability['state']): AttachmentCapability {
  return {
    ...destination,
    mode: 'visual',
    fingerprint: providerModelFingerprint(destination.provider, destination.model, destination.endpoint),
    state,
    reason: state === 'verified' ? 'synthetic_probe_matched' : 'probe_inconclusive',
    proof_id: state === 'verified' ? 'a'.repeat(64) : null,
    expires_at_ms: Date.now() + 60_000
  };
}
function fixture() {
  const client = {
    readAttachmentPart: vi.fn(),
    getAttachmentCapability: vi.fn<() => AttachmentCapability | undefined>(() => undefined),
    probeAttachmentCapability: vi.fn(async (d: AttachmentDestination) =>
      cap(d, d.model === 'reader' ? 'verified' : 'unknown')
    ),
    listProviderModels: vi.fn(async () => ['default', 'reader'])
  };
  const resolve = (signal = new AbortController().signal) =>
    new AttachmentReaderDiscovery(client, preferred, signal, () => {}).resolve('visual');
  return { client, resolve };
}
it('prefers fresh proof for the configured model without listing or probing', async () => {
  const { client, resolve } = fixture();
  client.getAttachmentCapability.mockReturnValue(cap(preferred, 'verified'));
  expect(await resolve()).toEqual(preferred);
  expect(client.listProviderModels).not.toHaveBeenCalled();
  expect(client.probeAttachmentCapability).not.toHaveBeenCalled();
});
it('reprobes expired evidence then discovers an alternate at the same endpoint and profile', async () => {
  const { client, resolve } = fixture();
  client.getAttachmentCapability.mockReturnValue({
    ...cap(preferred, 'verified'),
    expires_at_ms: Date.now() - 1
  });
  expect(await resolve()).toEqual({ ...preferred, model: 'reader' });
  expect(client.listProviderModels).toHaveBeenCalledWith(
    preferred.provider,
    preferred.endpoint,
    expect.any(AbortSignal)
  );
  expect(client.probeAttachmentCapability.mock.calls.map(([d]) => d)).toEqual([
    preferred,
    { ...preferred, model: 'reader' }
  ]);
  expect(client.readAttachmentPart).not.toHaveBeenCalled();
});
it('shares a synthetic probe and lets the second waiter finish after the first cancels', async () => {
  const { client, resolve } = fixture();
  let finish!: (capability: AttachmentCapability) => void;
  client.probeAttachmentCapability.mockImplementation(
    () =>
      new Promise((r) => {
        finish = r;
      })
  );
  const firstOwner = new AbortController();
  const first = resolve(firstOwner.signal),
    second = resolve();
  firstOwner.abort();
  await expect(first).rejects.toThrow('ATTACHMENT_ACCESS_EXPIRED');
  finish(cap(preferred, 'verified'));
  expect(await second).toEqual(preferred);
  expect(client.probeAttachmentCapability).toHaveBeenCalledTimes(1);
});
it.each([
  ['provider returned HTTP 401', 'PROVIDER_AUTHENTICATION'],
  ['request timed out', 'PROVIDER_TIMEOUT'],
  ['connection refused', 'CAPABILITY_UNAVAILABLE']
])('stops discovery on %s', async (message, reason) => {
  const { client, resolve } = fixture();
  client.probeAttachmentCapability.mockRejectedValue(new Error(message));
  await expect(resolve()).rejects.toThrow(reason);
  expect(client.probeAttachmentCapability).toHaveBeenCalledTimes(1);
  expect(client.listProviderModels).not.toHaveBeenCalled();
});
it('reports missing visual capability only after explicit rejection for every candidate', async () => {
  const { client, resolve } = fixture();
  client.probeAttachmentCapability.mockRejectedValue(
    new Error('provider returned HTTP 400 code=unsupported_modality')
  );
  await expect(resolve()).rejects.toThrow('NO_VISUAL_ATTACHMENT_READER');
  expect(client.probeAttachmentCapability).toHaveBeenCalledTimes(2);
});
it('distinguishes inconclusive probes from exhausted discovery budgets', async () => {
  const { client, resolve } = fixture();
  client.listProviderModels.mockResolvedValueOnce(['default']);
  await expect(resolve()).rejects.toThrow('ATTACHMENT_CAPABILITY_UNCONFIRMED');
  client.listProviderModels.mockResolvedValue(Array.from({ length: 30 }, (_, i) => 'candidate' + i));
  client.probeAttachmentCapability.mockClear();
  await expect(resolve()).rejects.toThrow('ATTACHMENT_DISCOVERY_LIMIT');
  expect(client.probeAttachmentCapability).toHaveBeenCalledTimes(8);
});

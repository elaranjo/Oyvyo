import { expect, it, vi } from 'vitest';
import { ATTACHMENT_USE_MS, authorizeAttachmentUse } from '../attachments/access';
import type { ChatAttachmentStore, AttachmentFile } from '../attachments/store';

const scope = { profileId: 'p', partition: 'p', windowId: 'w', conversation: [] };
const destination = {
  provider: 'ollama' as const,
  endpoint: 'http://localhost:11434',
  model: 'model',
  profile_id: 'p',
  revision: '1'
};
const file: AttachmentFile = {
  info: { id: 'file', kind: 'text', mode: 'text', size: 1, name: 'ficha.txt' },
  data: Buffer.from('x'),
  lifetime: new AbortController()
};
const options = () => ({
  scope,
  store: { resolve: () => file } as unknown as ChatAttachmentStore,
  ids: ['file'],
  question: 'Qual o prazo?',
  destination,
  current: () => true,
  configSignal: new AbortController().signal,
  modeFor: () => 'text' as const,
  confirm: vi.fn(async () => true)
});

it('binds access to the file, representation, purpose, destination, and live owner', async () => {
  let current = true;
  const input = options();
  const access = await authorizeAttachmentUse({ ...input, current: () => current });
  expect(input.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ destination: expect.stringContaining('pode executar na nuvem') })
  );
  expect(access.grantFor('file', 'text')).toMatchObject({
    source_id: 'file',
    window_id: 'w',
    destination,
    purpose_sha256: expect.stringMatching(/^[0-9a-f]{64}$/)
  });
  expect(() => access.grantFor('other', 'text')).toThrow('ATTACHMENT_SCOPE_MISMATCH');
  expect(() => access.grantFor('file', 'visual')).toThrow('ATTACHMENT_SCOPE_MISMATCH');
  current = false;
  expect(() => access.check()).toThrow('ATTACHMENT_ACCESS_EXPIRED');
});

it('requires affirmative attachment consent and expires it even for a loopback destination', async () => {
  const input = options();
  await expect(authorizeAttachmentUse({ ...input, confirm: async () => false })).rejects.toThrow(
    'ATTACHMENT_ACCESS_DECLINED'
  );
  vi.useFakeTimers();
  try {
    const access = await authorizeAttachmentUse(input);
    vi.setSystemTime(Date.now() + ATTACHMENT_USE_MS + 1);
    expect(() => access.grantFor('file', 'text')).toThrow('ATTACHMENT_ACCESS_EXPIRED');
  } finally {
    vi.useRealTimers();
  }
});

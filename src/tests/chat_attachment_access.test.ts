import { expect, it, vi } from 'vitest';
import { ATTACHMENT_USE_MS, attachmentDestinationLabel, authorizeAttachmentUse } from '../attachments/access';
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
  expect(attachmentDestinationLabel(destination)).toContain('pode executar na nuvem');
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

it('requires a live authorized owner and expires access even for a loopback destination', async () => {
  const input = options();
  await expect(authorizeAttachmentUse({ ...input, current: () => false })).rejects.toThrow(
    'ATTACHMENT_ACCESS_EXPIRED'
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

it('authorizes actual files, modes and readers while keeping derived delivery separate', async () => {
  const input = options();
  const access = await authorizeAttachmentUse(input);
  const reader = { ...destination, model: 'visual-reader' };
  expect(() => access.grantFor('file', 'visual', reader)).toThrow('ATTACHMENT_SCOPE_MISMATCH');
  await access.authorizeTransfer(['file'], 'visual', reader);
  await access.authorizeTransfer(['file'], 'visual', reader);
  expect(input.confirm).not.toHaveBeenCalled();
  expect(access.grantFor('file', 'visual', reader)).toMatchObject({
    source_id: 'file',
    destination: reader,
    mode: 'visual'
  });
  expect(() => access.assertTransfer(['file'], 'derived', reader)).toThrow();
  expect(() => access.assertTransfer(['file'], 'derived', destination)).not.toThrow();
  await expect(
    access.authorizeTransfer(['file'], 'visual', { ...reader, endpoint: 'http://elsewhere' })
  ).rejects.toThrow();
  expect(input.confirm).not.toHaveBeenCalled();
});

it.each(['revoke', 'reconfigure'])('discards a pending reader grant on %s', async (outcome) => {
  const input = options(),
    controller = new AbortController();
  const ownFile = { ...file, lifetime: new AbortController() };
  const access = await authorizeAttachmentUse({
    ...input,
    configSignal: controller.signal,
    store: { resolve: () => ownFile } as unknown as ChatAttachmentStore
  });
  const reader = { ...destination, model: 'other' };
  if (outcome === 'revoke') ownFile.lifetime.abort();
  else controller.abort();
  await expect(access.authorizeTransfer(['file'], 'visual', reader)).rejects.toThrow();
  expect(() => access.grantFor('file', 'visual', reader)).toThrow();
  expect(() => access.assertTransfer(['file'], 'derived', destination)).toThrow();
});

it.each([{ endpoint: 'http://localhost:23456' }, { provider: 'openai' as const, endpoint: undefined }])(
  'requires a new user request before sending derived evidence to a changed destination',
  async change => {
    const config = new AbortController();
    const original = options();
    const access = await authorizeAttachmentUse({ ...original, configSignal:config.signal });
    const next = { ...destination, ...change, revision:'2' };
    await expect(access.authorizeTransfer(['file'], 'derived', next)).rejects.toThrow('SCOPE_MISMATCH');
    config.abort();
    expect(() => access.assertTransfer(['file'], 'derived', destination)).toThrow('ACCESS_EXPIRED');
    const following = await authorizeAttachmentUse({ ...original, destination:next, question:'Continue.' });
    following.assertTransfer(['file'], 'derived', next);
    expect(following.grantFor('file','text').destination).toEqual(next);
  }
);

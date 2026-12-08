import { expect, it, vi } from 'vitest';
import { resolveAttachmentTurn } from '../attachments/turn';
import type { AttachmentAccess } from '../attachments/access';
import type { AttachmentPart, AttachmentMode, AttachmentDestination } from '../attachments/contracts';
import { providerModelFingerprint } from '../core/rust_sidecar_client';
import { readAttachmentPdf, prepareAttachmentPng } from '../core/agent_pdf';
vi.mock('../core/agent_pdf', () => ({ readAttachmentPdf: vi.fn(), prepareAttachmentPng: vi.fn() }));

function turn(kind: 'text' | 'pdf' | 'png', contents: string, question: string, pages: number[] = []) {
  const dest = { provider: 'ollama' as const, model: 'reader', revision: 'r', profile_id: 'p' };
  const mode = kind === 'png' ? 'visual' : 'text';
  const file = {
    info: { id: 'id', name: 'origem.' + kind, kind, size: contents.length, mode },
    data: Buffer.from(contents),
    lifetime: new AbortController()
  };
  const access = {
    question,
    destination: dest,
    uses: [{ file, mode }],
    signal: file.lifetime.signal,
    check: vi.fn(),
    assertTransfer: vi.fn(),
    authorizeTransfer: vi.fn(),
    grantFor: vi.fn()
  } as unknown as AttachmentAccess;
  const client = {
    planWithProvider: vi.fn(async () =>
      JSON.stringify({
        browser: false,
        fields: [],
        preferred_file: null,
        fill_only: false,
        reads: [{ visual: kind === 'png', pages, visual_pages: [] }]
      })
    ),
    listProviderModels: vi.fn(),
    probeAttachmentCapability: vi.fn(),
    getAttachmentCapability: vi.fn((_dest: AttachmentDestination, mode: AttachmentMode) => ({
      mode,
      state: 'verified' as const,
      reason: 'synthetic_probe_matched' as const,
      fingerprint: providerModelFingerprint('ollama', 'reader'),
      revision: 'r',
      profile_id: 'p',
      expires_at_ms: Date.now() + 60000,
      proof_id: 'proof'
    })),
    readAttachmentPart: vi.fn(async (_dest, _cap, _question, part: AttachmentPart) => {
      const value = part.png === 'chart-pixels' ? 'azul' : part.text?.includes('código X71') ? 'X71' : '';
      return JSON.stringify({
        status: value ? 'found' : 'missing',
        answer: value,
        quote: part.png ? '' : value,
        facts: []
      });
    })
  };
  return {
    read: (previous: string[] = []) => resolveAttachmentTurn(client, access, access.signal, previous),
    client
  };
}
it('grounds TXT and passes the previous question for a follow-up', async () => {
  const { read, client } = turn('text', 'código X71', 'E o código dele?');
  expect((await read(['Qual foi o produto?'])).answer).toContain('X71\n\norigem.text');
  expect(client.readAttachmentPart.mock.calls[0][3].previous_questions).toEqual(['Qual foi o produto?']);
});
it('preserves the original second-page locator', async () => {
  vi.mocked(readAttachmentPdf).mockResolvedValue({
    status: 'read',
    partial: true,
    pageCount: 3,
    pages: [{ number: 2, text: 'código X71', partial: false }]
  });
  expect((await turn('pdf', '', 'O que consta na página 2?', [2]).read()).answer).toBe(
    'X71\n\norigem.pdf, p. 2'
  );
});
it('reads pixels for a chart', async () => {
  vi.mocked(prepareAttachmentPng).mockResolvedValue('chart-pixels');
  expect((await turn('png', '', 'Que cor aparece no gráfico?').read()).answer).toContain('azul');
});
it('selects a matching late passage and discloses incomplete coverage', async () => {
  const { read, client } = turn(
    'text',
    ' '.padEnd(35 * 12288, 'a') + 'código X71',
    'Leia todo o documento e encontre o código'
  );
  const { answer } = await read();
  expect(answer).toContain('X71');
  expect(answer).toContain('leitura parcial');
  expect(client.readAttachmentPart).toHaveBeenCalledTimes(32);
});

it('retains a late PDF page locator when ranking a document beyond the reading budget', async () => {
  const pages = Array.from({ length: 40 }, (_, i) => ({
    number: i + 1,
    text: i === 38 ? 'código X71' : 'Outros dados',
    partial: false
  }));
  vi.mocked(readAttachmentPdf).mockResolvedValue({
    status: 'read',
    partial: false,
    pageCount: 40,
    pages
  });
  const { answer } = await turn('pdf', '', 'Qual é o código?').read();
  expect(answer).toContain('X71');
  expect(answer).toContain('p. 39');
  expect(answer).toContain('leitura parcial');
});

it.each([
  ['PROVIDER_AUTHENTICATION', 'credencial'],
  ['PROVIDER_TIMEOUT', 'tempo de resposta'],
  ['NO_VISUAL_ATTACHMENT_READER', 'Busque um modelo capaz de interpretar imagens'],
  ['PDF_ENCRYPTED', 'senha']
])('explains %s without requiring a manual capability check', async (reason, phrase) => {
  const { readerFailure } = await import('../attachments/turn.js');
  const { AttachmentError } = await import('../attachments/limits.js');
  expect(readerFailure('visual',new AttachmentError(reason))).toContain(phrase);
});

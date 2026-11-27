import { expect, it, vi } from 'vitest';
import { readCurrentPageForChat } from '../core/browser_task_runtime';
import { AgentPrivateInputs } from '../security/agent_private_input';

const page = { isPdf: true, url: 'https://example.test/document', title: '', text: '', fields: [],
  width: 700, height: 600, scrollY: 0, scrollHeight: 600, documentStats: { documentId: 'a'.repeat(32), sourceTextUnits: 0 } };
const packet = { status: 'read' as const, title: 'Registro de campo', text: 'O levantamento inclui nove ninhos.', partial: false };
const lease = { isCurrent: () => true, timeoutMs: 5000 };
it('reads an extensionless PDF from the current document and carries its limits into evidence', async () => {
  const manager = { evaluateAgent: vi.fn().mockResolvedValue(page), readAgentPdf: vi.fn().mockResolvedValue({ ...packet, partial: true }) };
  const result = await readCurrentPageForChat(manager as any, new AgentPrivateInputs({ profileId: 'test', tabId: 'one', url: page.url }), 'Resuma o levantamento', lease);
  expect(manager.readAgentPdf).toHaveBeenCalledWith(page.url);
  expect(result).toMatchObject({ title: packet.title, url: page.url, text: packet.text, content: { limitations: ['text_limit'] } });
});
it('discards a PDF read that races a document replacement at the same URL', async () => {
  const manager = { evaluateAgent: vi.fn().mockResolvedValueOnce(page).mockResolvedValueOnce({ ...page,
    documentStats: { documentId: 'b'.repeat(32) } }), readAgentPdf: vi.fn().mockResolvedValue(packet) };
  expect(await readCurrentPageForChat(manager as any, new AgentPrivateInputs({ profileId: 'test', tabId: 'one', url: page.url }), 'Descreva', lease)).toBeUndefined();
});
it('treats an HTML page with a PDF-looking URL as HTML', async () => {
  const manager = { evaluateAgent: vi.fn().mockResolvedValue({ ...page, isPdf: false, url: 'https://example.test/doc.pdf',
    text: 'O catálogo foi atualizado.' }), readAgentPdf: vi.fn() };
  const result = await readCurrentPageForChat(manager as any, new AgentPrivateInputs({ profileId: 'test', tabId: 'one', url: page.url }), 'Leia', lease);
  expect(result?.text).toBe('O catálogo foi atualizado.');
  expect(manager.readAgentPdf).not.toHaveBeenCalled();
});
it('distinguishes an unreadable PDF from text found in its viewer', async () => {
  const manager = { evaluateAgent: vi.fn().mockResolvedValue({ ...page, text: 'Zoom' }),
    readAgentPdf: vi.fn().mockResolvedValue({ status: 'no_text' }) };
  const inputs = new AgentPrivateInputs({ profileId: 'test', tabId: 'one', url: page.url });
  expect(await readCurrentPageForChat(manager as any, inputs, 'Leia', lease)).toMatchObject({ text: '', pdfIssue: 'no_text' });
});

import { describe, expect, it } from 'vitest';
import { agentPdfReadbackIsSafe } from '../core/agent_pdf';

describe('agent PDF export privacy readback', () => {
  it('accepts complete text-only output with public content', () => {
    expect(agentPdfReadbackIsSafe({
      status: 'read', text: 'Flight summary: São Paulo to Maceió.', title: 'Public summary', partial: false,
      auditText: '{"Title":"Public summary"}', containsImages: false,
    })).toBe(true);
  });

  it.each([
    ['credential text', 'Public receipt\napi_token=synthetic-export-secret', '', false],
    ['unlabelled payment card text', 'Payment number 4111111111111111', '', false],
    ['unlabelled phone text', 'Contact (11) 91234-5678', '', false],
    ['unlabelled CNPJ text', 'CNPJ 04.252.011/0001-10', '', false],
    ['unlabelled IBAN text', 'IBAN GB82 WEST 1234 5698 7654 32', '', false],
    ['formatted US SSN text', 'SSN 123-45-6789', '', false],
    ['sensitive URL', 'See https://example.test/callback?access_token=synthetic-export-secret', '', false],
    ['credential metadata', 'Public receipt', '{"Author":"Bearer synthetic-export-secret"}', false],
    ['raster content', 'Public receipt', '', true],
  ])('rejects %s from the generated artifact', (_case, text, auditText, containsImages) => {
    expect(agentPdfReadbackIsSafe({ status: 'read', text, title: 'Receipt', partial: false, auditText, containsImages })).toBe(false);
  });

  it.each([
    { status: 'no_text' as const },
    { status: 'encrypted' as const },
    { status: 'form' as const },
    { status: 'active_content' as const },
    { status: 'unavailable' as const },
  ])('rejects an unreadable generated artifact', read => {
    expect(agentPdfReadbackIsSafe(read)).toBe(false);
  });

  it('rejects partial output instead of treating unseen pages as clean', () => {
    expect(agentPdfReadbackIsSafe({ status: 'read', text: 'Public receipt', title: 'Receipt', partial: true, containsImages: false })).toBe(false);
  });
});

import { beforeAll, describe, expect, it, vi } from 'vitest';

let hasUnsafePdfActiveContent: (evidence?: {
  openAction?: unknown; attachments?: unknown; docActions?: unknown; pageActions?: unknown; annotations?: unknown;
}) => boolean;
let inspectPdfCatalogSecurity: (document: {
  getOpenAction(): Promise<unknown>; getAttachments(): Promise<unknown>; getJSActions(): Promise<unknown>;
}) => Promise<boolean>;
let inspectPdfPageSecurity: (page: {
  getJSActions(): Promise<unknown>; getAnnotations(options: { intent: 'display' }): Promise<unknown>;
}) => Promise<{ safe: boolean; annotations: unknown[] }>;

beforeAll(async () => {
  ({ hasUnsafePdfActiveContent, inspectPdfCatalogSecurity, inspectPdfPageSecurity } = await import('../pdf_reader/active_content.mjs'));
});

describe('PDF export active-content inspection', () => {
  it('allows passive destinations and annotations without JavaScript', () => {
    expect(hasUnsafePdfActiveContent({
      openAction: new Map([['dest', ['page-1', 'Fit']]]),
      attachments: null,
      docActions: null,
      pageActions: null,
      annotations: [{ url: 'https://example.test/public', hasJSActions: false }],
    })).toBe(false);
  });

  it.each([
    ['catalog action', { openAction: new Map([['action', { type: 'Launch' }]]) }],
    ['unknown open action shape', { openAction: { action: 'unknown' } }],
    ['embedded attachment', { attachments: new Map([['payload.txt', {}]]) }],
    ['document JavaScript', { docActions: new Map([['OpenAction', ['code']]]) }],
    ['page JavaScript', { pageActions: new Map([['PageOpen', ['code']]]) }],
    ['annotation JavaScript', { annotations: [{ hasJSActions: true }] }],
    ['unknown annotation shape', { annotations: [null] }],
  ])('rejects %s', (_case, evidence) => {
    expect(hasUnsafePdfActiveContent(evidence)).toBe(true);
  });

  it('queries catalog actions, attachments and JavaScript before reading an export', async () => {
    const document = {
      getOpenAction: vi.fn(async (): Promise<unknown> => new Map([['dest', ['page-1', 'Fit']]])),
      getAttachments: vi.fn(async (): Promise<unknown> => null),
      getJSActions: vi.fn(async (): Promise<unknown> => null),
    };
    await expect(inspectPdfCatalogSecurity(document)).resolves.toBe(true);
    expect(document.getOpenAction).toHaveBeenCalledOnce();
    expect(document.getAttachments).toHaveBeenCalledOnce();
    expect(document.getJSActions).toHaveBeenCalledOnce();
    document.getAttachments.mockResolvedValue(new Map([['payload.txt', {}]]));
    await expect(inspectPdfCatalogSecurity(document)).resolves.toBe(false);
  });

  it('queries page JavaScript and annotation actions for every audited page', async () => {
    const page = {
      getJSActions: vi.fn(async (): Promise<unknown> => null),
      getAnnotations: vi.fn(async (): Promise<unknown> => [{ hasJSActions: false }]),
    };
    await expect(inspectPdfPageSecurity(page)).resolves.toMatchObject({ safe: true, annotations: [{ hasJSActions: false }] });
    page.getJSActions.mockResolvedValue(new Map([['PageOpen', ['code']]]));
    await expect(inspectPdfPageSecurity(page)).resolves.toMatchObject({ safe: false });
    page.getJSActions.mockResolvedValue(null);
    page.getAnnotations.mockResolvedValue([{ hasJSActions: true }]);
    await expect(inspectPdfPageSecurity(page)).resolves.toMatchObject({ safe: false });
  });
});

export function hasUnsafePdfActiveContent(evidence?: {
  openAction?: unknown;
  attachments?: unknown;
  docActions?: unknown;
  pageActions?: unknown;
  annotations?: unknown;
}): boolean;
export function inspectPdfCatalogSecurity(document: {
  getOpenAction(): Promise<unknown>;
  getAttachments(): Promise<unknown>;
  getJSActions(): Promise<unknown>;
}): Promise<boolean>;
export function inspectPdfPageSecurity(page: {
  getJSActions(): Promise<unknown>;
  getAnnotations(options: { intent: 'display' }): Promise<unknown>;
}): Promise<{ safe: boolean; annotations: unknown[] }>;

/** Fail closed on PDF catalog/page actions and embedded files before agent delivery. */
export function hasUnsafePdfActiveContent({ openAction, attachments, docActions, pageActions, annotations } = {}) {
  if (openAction != null && (!(openAction instanceof Map) || [...openAction.keys()].some(key => key !== 'dest'))) return true;
  if (attachments != null && (!(attachments instanceof Map) || attachments.size > 0)) return true;
  if (docActions != null && (!(docActions instanceof Map) || docActions.size > 0)) return true;
  if (pageActions != null && (!(pageActions instanceof Map) || pageActions.size > 0)) return true;
  if (annotations !== undefined && (!Array.isArray(annotations) || annotations.some(annotation =>
    !annotation || typeof annotation !== 'object' || annotation.hasJSActions === true))) return true;
  return false;
}

export async function inspectPdfCatalogSecurity(document) {
  try {
    const [openAction, attachments, docActions] = await Promise.all([
      document.getOpenAction(), document.getAttachments(), document.getJSActions(),
    ]);
    return !hasUnsafePdfActiveContent({ openAction, attachments, docActions });
  } catch { return false; }
}

export async function inspectPdfPageSecurity(page) {
  try {
    const [pageActions, annotations] = await Promise.all([
      page.getJSActions(), page.getAnnotations({ intent: 'display' }),
    ]);
    return { safe: !hasUnsafePdfActiveContent({ pageActions, annotations }), annotations };
  } catch { return { safe: false, annotations: [] }; }
}

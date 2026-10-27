export function shouldAcceptTabPreviewUpdate(
  agentBusy: boolean,
  dataUrl: string | null | undefined,
  tabId: string | null | undefined,
  activeTabId: string | null,
): boolean {
  if (agentBusy && dataUrl) return false;
  return tabId === activeTabId || !tabId;
}

export function shouldDisplayTabPreview(agentBusy: boolean, previewUrl: string | null): previewUrl is string {
  return !agentBusy && Boolean(previewUrl);
}

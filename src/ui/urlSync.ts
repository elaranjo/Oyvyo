export interface UrlSyncTab {
  id: string;
  url: string;
}

export function getActiveTabUrl(tabs: UrlSyncTab[], activeTabId: string | null): string | null {
  if (!activeTabId) return null;
  return tabs.find((tab) => tab.id === activeTabId)?.url ?? null;
}

export function shouldSyncActiveTabUrl(tabId: string, activeTabId: string | null): boolean {
  return tabId === activeTabId;
}

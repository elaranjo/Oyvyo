import { isAttachmentConversationReference } from './types';
import type { SerializableTab, SerializableWindow } from './types';
import { canonicalizeUrl, isEligibleForHistory } from '../history/url_sanitizer';

export interface TabInput {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  pinned?: boolean;
  groupId?: string;
  muted?: boolean;
  lastAccessed?: number;
  reattachFiles?: boolean;
  attachmentConversationId?: string;
  partition?: string;
}

export interface WindowInput {
  id: string;
  tabs: TabInput[];
  activeTabIndex: number;
  bounds?: { x: number; y: number; width: number; height: number };
  isMaximized?: boolean;
  partition?: string;
  groups?: SerializableWindow['groups'];
  mruTabIds?: string[];
  closingPolicy?: SerializableWindow['closingPolicy'];
}

/**
 * Serializes window and tab state into a sanitized, safe representation.
 * - Filters out private partitions.
 * - Strips userinfo credentials and sensitive tokens from URLs.
 * - Filters out invalid or internal schemes.
 * - Preserves exact tab ordering and active tab index.
 */
export function serializeSessionWindows(windows: WindowInput[]): SerializableWindow[] {
  const result: SerializableWindow[] = [];

  for (const win of windows) {
    if (win.partition && (win.partition.startsWith('private') || win.partition.includes('persist:private'))) {
      continue;
    }

    const sanitizedTabs: SerializableTab[] = [];
    const activeSourceId = win.tabs[Math.max(0, Math.min(win.activeTabIndex, Math.max(0, win.tabs.length - 1)))]?.id;
    for (const tab of win.tabs) {
      const tabPartition = tab.partition || win.partition;
      if (tabPartition && (tabPartition.startsWith('private') || tabPartition.includes('persist:private'))) {
        continue;
      }
      const canonical = isEligibleForHistory(tab.url, tabPartition)
        ? canonicalizeUrl(tab.url, { stripFragment: false })
        : null;
      if (!canonical && !isAttachmentConversationReference(tab.attachmentConversationId)) continue;
      sanitizedTabs.push({
        id: tab.id,
        url: canonical ?? 'oyvyo://newtab',
        title: canonical ? tab.title || 'Untitled' : 'Nova aba',
        favicon: canonical ? tab.favicon : undefined,
        pinned: tab.pinned,
        groupId: tab.groupId,
        muted: Boolean(tab.muted),
        ...(isAttachmentConversationReference(tab.attachmentConversationId) ? {attachmentConversationId:tab.attachmentConversationId} : {}),
        ...(tab.reattachFiles === true ? {reattachFiles:true} : {}),
        lastAccessed: tab.lastAccessed,
      });
    }

    if (sanitizedTabs.length > 0) {
      const activeIdx = activeSourceId
        ? Math.max(0, sanitizedTabs.findIndex((tab) => tab.id === activeSourceId))
        : Math.max(0, Math.min(win.activeTabIndex, sanitizedTabs.length - 1));
      const visibleIds = new Set(sanitizedTabs.map((tab) => tab.id));
      const groups = (win.groups ?? [])
        .map((group) => ({ ...group, orderedMemberIds: group.orderedMemberIds.filter((id) => visibleIds.has(id)) }))
        .filter((group) => group.orderedMemberIds.length > 0);
      result.push({
        id: win.id,
        tabs: sanitizedTabs,
        activeTabIndex: activeIdx,
        bounds: win.bounds,
        isMaximized: win.isMaximized,
        groups,
        mruTabIds: win.mruTabIds?.filter((id) => visibleIds.has(id)),
        closingPolicy: win.closingPolicy,
      });
    }
  }

  return result;
}

export const serializeWindowSnapshots = serializeSessionWindows;


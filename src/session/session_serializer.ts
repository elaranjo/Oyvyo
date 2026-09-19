import type { SerializableTab, SerializableWindow } from './types';
import { canonicalizeUrl, isEligibleForHistory } from '../history/url_sanitizer';

export interface TabInput {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  pinned?: boolean;
  partition?: string;
}

export interface WindowInput {
  id: string;
  tabs: TabInput[];
  activeTabIndex: number;
  bounds?: { x: number; y: number; width: number; height: number };
  isMaximized?: boolean;
  partition?: string;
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
    for (const tab of win.tabs) {
      const tabPartition = tab.partition || win.partition;
      if (tabPartition && (tabPartition.startsWith('private') || tabPartition.includes('persist:private'))) {
        continue;
      }
      if (!isEligibleForHistory(tab.url, tabPartition)) {
        continue;
      }
      const canonical = canonicalizeUrl(tab.url, { stripFragment: false });
      if (!canonical) {
        continue;
      }
      sanitizedTabs.push({
        id: tab.id,
        url: canonical,
        title: tab.title || 'Untitled',
        favicon: tab.favicon,
        pinned: tab.pinned,
      });
    }

    if (sanitizedTabs.length > 0) {
      const activeIdx = Math.max(0, Math.min(win.activeTabIndex, sanitizedTabs.length - 1));
      result.push({
        id: win.id,
        tabs: sanitizedTabs,
        activeTabIndex: activeIdx,
        bounds: win.bounds,
        isMaximized: win.isMaximized,
      });
    }
  }

  return result;
}

export const serializeWindowSnapshots = serializeSessionWindows;


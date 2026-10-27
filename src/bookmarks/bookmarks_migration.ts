import type { BookmarksStore } from './bookmarks_store';
import {
  TOOLBAR_FOLDER_ID,
  type BookmarkFolderNode,
  type BookmarkImportSummary,
  type BookmarkItemNode,
  type BookmarksData,
} from './types';
import { canonicalizeBookmarkUrl } from './url_canonicalizer';

export interface LegacyBookmarkItem {
  id?: string;
  title?: string;
  url?: string;
  folder?: string;
  dateAdded?: number;
  favicon?: string;
}

export interface LegacyBookmarksPayload {
  bookmarks?: LegacyBookmarkItem[];
  barVisible?: boolean;
}

/**
 * Performs atomic, idempotent migration of legacy bookmarks payload into the BookmarksStore.
 */
export async function performLegacyMigration(
  store: BookmarksStore,
  payload: LegacyBookmarksPayload
): Promise<BookmarkImportSummary> {
  const currentData = store.getRawData();
  if (currentData.legacyMigration !== 'pending') {
    return { added: 0, skippedDuplicates: 0, invalid: 0, totalProcessed: 0 };
  }

  const rawItems = Array.isArray(payload.bookmarks) ? payload.bookmarks : [];
  const nextData: BookmarksData = JSON.parse(JSON.stringify(currentData));

  // Build existing canonical URL set
  const existingUrls = new Set<string>();
  for (const node of Object.values(nextData.nodes)) {
    if (node.type === 'bookmark') {
      existingUrls.add((node as BookmarkItemNode).url);
    }
  }

  // Map to find or create folders under TOOLBAR_FOLDER_ID
  const folderCache = new Map<string, string>(); // folderName -> folderId
  for (const node of Object.values(nextData.nodes)) {
    if (node.type === 'folder' && node.parentId === TOOLBAR_FOLDER_ID) {
      folderCache.set(node.title.toLowerCase(), node.id);
    }
  }

  let added = 0;
  let skippedDuplicates = 0;
  let invalid = 0;

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') {
      invalid++;
      continue;
    }

    if (!item.url || typeof item.url !== 'string') {
      invalid++;
      continue;
    }

    const canonicalUrl = canonicalizeBookmarkUrl(item.url);
    if (!canonicalUrl) {
      invalid++;
      continue;
    }

    if (existingUrls.has(canonicalUrl)) {
      skippedDuplicates++;
      continue;
    }

    const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : canonicalUrl;
    const now = typeof item.dateAdded === 'number' && item.dateAdded > 0 ? item.dateAdded : Date.now();

    let targetParentId = TOOLBAR_FOLDER_ID;

    // If item specified a folder name, place into corresponding folder under toolbar
    if (typeof item.folder === 'string' && item.folder.trim()) {
      const folderName = item.folder.trim();
      const folderKey = folderName.toLowerCase();
      let folderId = folderCache.get(folderKey);

      if (!folderId) {
        folderId = `folder-migrated-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
        const newFolder: BookmarkFolderNode = {
          id: folderId,
          type: 'folder',
          title: folderName,
          parentId: TOOLBAR_FOLDER_ID,
          children: [],
          dateAdded: now,
        };
        nextData.nodes[folderId] = newFolder;
        (nextData.nodes[TOOLBAR_FOLDER_ID] as BookmarkFolderNode).children.push(folderId);
        folderCache.set(folderKey, folderId);
      }
      targetParentId = folderId;
    }

    const bmId = `bm-migrated-${now}-${Math.random().toString(36).substr(2, 6)}`;
    const bmNode: BookmarkItemNode = {
      id: bmId,
      type: 'bookmark',
      title,
      url: canonicalUrl,
      parentId: targetParentId,
      favicon: item.favicon,
      dateAdded: now,
    };

    nextData.nodes[bmId] = bmNode;
    (nextData.nodes[targetParentId] as BookmarkFolderNode).children.push(bmId);
    existingUrls.add(canonicalUrl);
    added++;
  }

  if (payload.barVisible !== undefined) {
    nextData.barPreferences.visible = Boolean(payload.barVisible);
  }

  await store.completeLegacyMigration(nextData);

  return {
    added,
    skippedDuplicates,
    invalid,
    totalProcessed: rawItems.length,
  };
}

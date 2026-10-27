import type { BookmarksStore } from './bookmarks_store';
import {
  TOOLBAR_FOLDER_ID,
  type BookmarkFolderNode,
  type BookmarkImportSummary,
  type BookmarkItemNode,
  type BookmarksData,
} from './types';
import { canonicalizeBookmarkUrl } from './url_canonicalizer';
import { validateBookmarksData } from './schemas';

export interface IntermediateBookmarkNode {
  type: 'bookmark' | 'folder';
  title: string;
  url?: string;
  children?: IntermediateBookmarkNode[];
  dateAdded?: number;
  favicon?: string;
}

/**
 * Imports a hierarchy of intermediate bookmark nodes transactionally into the BookmarksStore.
 */
export async function importIntermediateTree(
  store: BookmarksStore,
  nodes: IntermediateBookmarkNode[],
  targetParentId: string = TOOLBAR_FOLDER_ID
): Promise<BookmarkImportSummary> {
  const currentData = store.getRawData();
  const nextData: BookmarksData = JSON.parse(JSON.stringify(currentData));

  if (!nextData.nodes[targetParentId] || nextData.nodes[targetParentId].type !== 'folder') {
    throw new Error(`Target parent folder '${targetParentId}' does not exist.`);
  }

  const existingUrls = new Set<string>();
  for (const node of Object.values(nextData.nodes)) {
    if (node.type === 'bookmark') {
      existingUrls.add((node as BookmarkItemNode).url);
    }
  }

  let added = 0;
  let skippedDuplicates = 0;
  let invalid = 0;
  let totalProcessed = 0;

  function processNodes(items: IntermediateBookmarkNode[], parentFolderId: string) {
    for (const item of items) {
      totalProcessed++;
      if (!item || typeof item !== 'object') {
        invalid++;
        continue;
      }

      const now = typeof item.dateAdded === 'number' && item.dateAdded > 0 ? item.dateAdded : Date.now();
      const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : 'Untitled';

      if (item.type === 'folder') {
        const folderId = `folder-import-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
        const folderNode: BookmarkFolderNode = {
          id: folderId,
          type: 'folder',
          title,
          parentId: parentFolderId,
          children: [],
          dateAdded: now,
        };
        nextData.nodes[folderId] = folderNode;
        (nextData.nodes[parentFolderId] as BookmarkFolderNode).children.push(folderId);

        if (Array.isArray(item.children)) {
          processNodes(item.children, folderId);
        }
      } else {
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

        const bmId = `bm-import-${now}-${Math.random().toString(36).substr(2, 6)}`;
        const bmNode: BookmarkItemNode = {
          id: bmId,
          type: 'bookmark',
          title,
          url: canonicalUrl,
          parentId: parentFolderId,
          favicon: item.favicon,
          dateAdded: now,
        };

        nextData.nodes[bmId] = bmNode;
        (nextData.nodes[parentFolderId] as BookmarkFolderNode).children.push(bmId);
        existingUrls.add(canonicalUrl);
        added++;
      }
    }
  }

  processNodes(nodes, targetParentId);

  if (added > 0) {
    nextData.revision += 1;
    nextData.lastUpdated = Date.now();
    validateBookmarksData(nextData);
    await (store as any).persist(nextData);
  }

  return {
    added,
    skippedDuplicates,
    invalid,
    totalProcessed,
  };
}

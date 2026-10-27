import {
  ROOT_NODE_ID,
  TOOLBAR_FOLDER_ID,
  OTHER_FOLDER_ID,
  type BookmarkCreateInput,
  type BookmarkFolderNode,
  type BookmarkItemNode,
  type BookmarkMoveInput,
  type BookmarkNode,
  type BookmarkQueryResult,
  type BookmarkReorderInput,
  type BookmarkUpdateInput,
  type BookmarksData,
} from './types';
import { validateBookmarksData } from './schemas';
import { canonicalizeBookmarkUrl } from './url_canonicalizer';

export class BookmarkMutationConflictError extends Error {
  constructor(public currentRevision: number, public expectedRevision: number) {
    super(`Conflict: store revision is ${currentRevision}, but baseRevision was ${expectedRevision}.`);
    this.name = 'BookmarkMutationConflictError';
  }
}

export class BookmarkOperationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BookmarkOperationError';
  }
}

function checkRevision(data: BookmarksData, baseRevision?: number): void {
  if (baseRevision !== undefined && baseRevision !== data.revision) {
    throw new BookmarkMutationConflictError(data.revision, baseRevision);
  }
}

function cloneData(data: BookmarksData): BookmarksData {
  return JSON.parse(JSON.stringify(data));
}

/**
 * Adds a new bookmark or folder node.
 */
export function addBookmarkNode(
  data: BookmarksData,
  input: BookmarkCreateInput,
  baseRevision?: number
): { node: BookmarkNode; nextData: BookmarksData } {
  checkRevision(data, baseRevision);
  const next = cloneData(data);

  const parentId = input.parentId || TOOLBAR_FOLDER_ID;
  const parentNode = next.nodes[parentId];
  if (!parentNode || parentNode.type !== 'folder') {
    throw new BookmarkOperationError(`Target parent folder '${parentId}' does not exist.`);
  }

  const type = input.type || 'bookmark';
  const now = input.dateAdded || Date.now();
  const id = `${type}-${now}-${Math.random().toString(36).substring(2, 8)}`;

  let newNode: BookmarkNode;
  if (type === 'bookmark') {
    if (!input.url) {
      throw new BookmarkOperationError('Bookmark node requires a url.');
    }
    const canonical = canonicalizeBookmarkUrl(input.url);
    if (!canonical) {
      throw new BookmarkOperationError(`Invalid or non-navigable URL: '${input.url}'`);
    }
    newNode = {
      id,
      type: 'bookmark',
      title: input.title.trim() || canonical,
      url: canonical,
      parentId,
      favicon: input.favicon,
      dateAdded: now,
    };
  } else {
    newNode = {
      id,
      type: 'folder',
      title: input.title.trim() || 'New Folder',
      parentId,
      children: [],
      dateAdded: now,
    };
  }

  next.nodes[id] = newNode;

  const children = (parentNode as BookmarkFolderNode).children;
  if (input.index !== undefined && input.index >= 0 && input.index <= children.length) {
    children.splice(input.index, 0, id);
  } else {
    children.push(id);
  }

  next.revision += 1;
  next.lastUpdated = now;

  validateBookmarksData(next);
  return { node: newNode, nextData: next };
}

/**
 * Updates an existing node's title, url, or favicon.
 */
export function updateBookmarkNode(
  data: BookmarksData,
  id: string,
  updates: BookmarkUpdateInput,
  baseRevision?: number
): { node: BookmarkNode; nextData: BookmarksData } {
  checkRevision(data, baseRevision);
  const next = cloneData(data);

  const node = next.nodes[id];
  if (!node) {
    throw new BookmarkOperationError(`Node '${id}' not found.`);
  }

  if (updates.title !== undefined) {
    node.title = updates.title.trim();
  }

  if (node.type === 'bookmark') {
    if (updates.url !== undefined) {
      const canonical = canonicalizeBookmarkUrl(updates.url);
      if (!canonical) {
        throw new BookmarkOperationError(`Invalid URL: '${updates.url}'`);
      }
      (node as BookmarkItemNode).url = canonical;
    }
    if (updates.favicon !== undefined) {
      (node as BookmarkItemNode).favicon = updates.favicon;
    }
  }

  node.dateModified = Date.now();
  next.revision += 1;
  next.lastUpdated = Date.now();

  validateBookmarksData(next);
  return { node, nextData: next };
}

/**
 * Removes a bookmark or folder node recursively.
 */
export function removeBookmarkNode(
  data: BookmarksData,
  id: string,
  baseRevision?: number
): BookmarksData {
  checkRevision(data, baseRevision);
  if ([ROOT_NODE_ID, TOOLBAR_FOLDER_ID, OTHER_FOLDER_ID].includes(id)) {
    throw new BookmarkOperationError(`Cannot remove protected system root '${id}'.`);
  }

  const next = cloneData(data);
  const targetNode = next.nodes[id];
  if (!targetNode) {
    return next; // Idempotent remove
  }

  // Remove from parent's children list
  if (targetNode.parentId && next.nodes[targetNode.parentId]) {
    const parent = next.nodes[targetNode.parentId] as BookmarkFolderNode;
    parent.children = parent.children.filter((cId) => cId !== id);
  }

  // Collect all descendants if folder
  function collectSubtree(nodeId: string, acc: Set<string>) {
    acc.add(nodeId);
    const n = next.nodes[nodeId];
    if (n && n.type === 'folder') {
      for (const childId of (n as BookmarkFolderNode).children) {
        collectSubtree(childId, acc);
      }
    }
  }

  const toDelete = new Set<string>();
  collectSubtree(id, toDelete);

  for (const delId of toDelete) {
    delete next.nodes[delId];
  }

  next.revision += 1;
  next.lastUpdated = Date.now();

  validateBookmarksData(next);
  return next;
}

/**
 * Moves a node to a different parent and/or index.
 */
export function moveBookmarkNode(
  data: BookmarksData,
  input: BookmarkMoveInput,
  baseRevision?: number
): BookmarksData {
  checkRevision(data, baseRevision);
  if ([ROOT_NODE_ID, TOOLBAR_FOLDER_ID, OTHER_FOLDER_ID].includes(input.id)) {
    throw new BookmarkOperationError(`Cannot move protected system folder '${input.id}'.`);
  }

  const next = cloneData(data);
  const node = next.nodes[input.id];
  if (!node) {
    throw new BookmarkOperationError(`Node '${input.id}' not found.`);
  }

  const targetParent = next.nodes[input.targetParentId];
  if (!targetParent || targetParent.type !== 'folder') {
    throw new BookmarkOperationError(`Target parent '${input.targetParentId}' is not a folder.`);
  }

  // Prevent moving folder into itself or its descendants
  if (node.type === 'folder') {
    let curr: string | null = input.targetParentId;
    while (curr) {
      if (curr === input.id) {
        throw new BookmarkOperationError(`Cannot move folder '${input.id}' into itself or its descendant.`);
      }
      curr = next.nodes[curr]?.parentId || null;
    }
  }

  // Remove from current parent
  const oldParent = next.nodes[node.parentId!];
  if (oldParent && oldParent.type === 'folder') {
    (oldParent as BookmarkFolderNode).children = (oldParent as BookmarkFolderNode).children.filter(
      (cId) => cId !== input.id
    );
  }

  // Add to target parent
  node.parentId = input.targetParentId;
  const targetChildren = (targetParent as BookmarkFolderNode).children;
  if (input.index !== undefined && input.index >= 0 && input.index <= targetChildren.length) {
    targetChildren.splice(input.index, 0, input.id);
  } else {
    targetChildren.push(input.id);
  }

  next.revision += 1;
  next.lastUpdated = Date.now();

  validateBookmarksData(next);
  return next;
}

/**
 * Reorders children within a folder.
 */
export function reorderBookmarkChildren(
  data: BookmarksData,
  input: BookmarkReorderInput,
  baseRevision?: number
): BookmarksData {
  checkRevision(data, baseRevision);
  const next = cloneData(data);

  const folder = next.nodes[input.parentId];
  if (!folder || folder.type !== 'folder') {
    throw new BookmarkOperationError(`Folder '${input.parentId}' not found.`);
  }

  const currentChildren = new Set((folder as BookmarkFolderNode).children);
  if (
    input.orderedChildIds.length !== currentChildren.size ||
    !input.orderedChildIds.every((id) => currentChildren.has(id))
  ) {
    throw new BookmarkOperationError('Ordered children list does not match existing children in folder.');
  }

  (folder as BookmarkFolderNode).children = [...input.orderedChildIds];

  next.revision += 1;
  next.lastUpdated = Date.now();

  validateBookmarksData(next);
  return next;
}

/**
 * Finds a bookmark by matching canonical URL.
 */
export function findBookmarkByUrl(data: BookmarksData, url: string): BookmarkItemNode | undefined {
  const canonical = canonicalizeBookmarkUrl(url);
  if (!canonical) return undefined;

  for (const node of Object.values(data.nodes)) {
    if (node.type === 'bookmark') {
      const bm = node as BookmarkItemNode;
      if (bm.url === canonical) {
        return bm;
      }
    }
  }
  return undefined;
}

/**
 * Performs search across all bookmarks by query.
 */
export function queryBookmarks(data: BookmarksData, query: string): BookmarkQueryResult[] {
  const q = query.trim().toLowerCase();
  const results: BookmarkQueryResult[] = [];

  for (const node of Object.values(data.nodes)) {
    if (node.id === ROOT_NODE_ID) continue;

    const matches =
      !q ||
      node.title.toLowerCase().includes(q) ||
      (node.type === 'bookmark' && (node as BookmarkItemNode).url.toLowerCase().includes(q));

    if (matches) {
      results.push({
        id: node.id,
        title: node.title,
        url: node.type === 'bookmark' ? (node as BookmarkItemNode).url : undefined,
        type: node.type,
        parentId: node.parentId,
        favicon: node.type === 'bookmark' ? (node as BookmarkItemNode).favicon : undefined,
        dateAdded: node.dateAdded,
      });
    }
  }

  return results;
}

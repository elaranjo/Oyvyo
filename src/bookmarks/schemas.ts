import {
  CURRENT_BOOKMARKS_SCHEMA_VERSION,
  ROOT_NODE_ID,
  TOOLBAR_FOLDER_ID,
  OTHER_FOLDER_ID,
  type BookmarkFolderNode,
  type BookmarkItemNode,
  type BookmarkNode,
  type BookmarksData,
} from './types';

export class BookmarkValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BookmarkValidationError';
  }
}

/**
 * Creates default initial BookmarksData structure for a new profile.
 */
export function createDefaultBookmarksData(profileId: string, legacyPending = false): BookmarksData {
  const now = Date.now();
  const rootNode: BookmarkFolderNode = {
    id: ROOT_NODE_ID,
    type: 'folder',
    title: 'Root',
    parentId: null,
    children: [TOOLBAR_FOLDER_ID, OTHER_FOLDER_ID],
    dateAdded: now,
  };

  const toolbarNode: BookmarkFolderNode = {
    id: TOOLBAR_FOLDER_ID,
    type: 'folder',
    title: 'Bookmarks Bar',
    parentId: ROOT_NODE_ID,
    children: [],
    dateAdded: now,
  };

  const otherNode: BookmarkFolderNode = {
    id: OTHER_FOLDER_ID,
    type: 'folder',
    title: 'Other Bookmarks',
    parentId: ROOT_NODE_ID,
    children: [],
    dateAdded: now,
  };

  return {
    schemaVersion: CURRENT_BOOKMARKS_SCHEMA_VERSION,
    profileId,
    revision: 1,
    rootId: ROOT_NODE_ID,
    nodes: {
      [ROOT_NODE_ID]: rootNode,
      [TOOLBAR_FOLDER_ID]: toolbarNode,
      [OTHER_FOLDER_ID]: otherNode,
    },
    barPreferences: {
      visible: true,
      showFavicons: true,
    },
    legacyMigration: legacyPending ? 'pending' : 'not_applicable',
    lastUpdated: now,
  };
}

/**
 * Validates BookmarksData structure against schema, checking for cycles, duplicate IDs, missing parents/children.
 */
export function validateBookmarksData(data: unknown): BookmarksData {
  if (!data || typeof data !== 'object') {
    throw new BookmarkValidationError('BookmarksData must be a non-null object.');
  }

  const obj = data as Record<string, any>;

  if (obj.schemaVersion !== CURRENT_BOOKMARKS_SCHEMA_VERSION) {
    throw new BookmarkValidationError(
      `Unsupported schemaVersion: expected ${CURRENT_BOOKMARKS_SCHEMA_VERSION}, received ${obj.schemaVersion}`
    );
  }

  if (typeof obj.profileId !== 'string' || !obj.profileId.trim()) {
    throw new BookmarkValidationError('BookmarksData must have a valid non-empty profileId.');
  }

  if (typeof obj.revision !== 'number' || obj.revision < 0) {
    throw new BookmarkValidationError('BookmarksData must have a non-negative revision number.');
  }

  if (obj.rootId !== ROOT_NODE_ID) {
    throw new BookmarkValidationError(`BookmarksData rootId must be '${ROOT_NODE_ID}'.`);
  }

  if (!obj.nodes || typeof obj.nodes !== 'object') {
    throw new BookmarkValidationError('BookmarksData must have a nodes dictionary.');
  }

  const nodes = obj.nodes as Record<string, BookmarkNode>;

  // Check essential root nodes exist
  if (!nodes[ROOT_NODE_ID] || nodes[ROOT_NODE_ID].type !== 'folder') {
    throw new BookmarkValidationError(`Root node '${ROOT_NODE_ID}' is missing or is not a folder.`);
  }
  if (!nodes[TOOLBAR_FOLDER_ID] || nodes[TOOLBAR_FOLDER_ID].type !== 'folder') {
    throw new BookmarkValidationError(`Toolbar folder '${TOOLBAR_FOLDER_ID}' is missing or is not a folder.`);
  }
  if (!nodes[OTHER_FOLDER_ID] || nodes[OTHER_FOLDER_ID].type !== 'folder') {
    throw new BookmarkValidationError(`Other folder '${OTHER_FOLDER_ID}' is missing or is not a folder.`);
  }

  // Validate each node
  for (const [id, node] of Object.entries(nodes)) {
    if (!node || typeof node !== 'object') {
      throw new BookmarkValidationError(`Node '${id}' is invalid or null.`);
    }

    if (node.id !== id) {
      throw new BookmarkValidationError(`Node key '${id}' does not match node.id '${node.id}'.`);
    }

    if (typeof node.title !== 'string') {
      throw new BookmarkValidationError(`Node '${id}' must have a string title.`);
    }

    if (id === ROOT_NODE_ID) {
      if (node.parentId !== null) {
        throw new BookmarkValidationError(`Root node must have parentId null.`);
      }
    } else {
      if (!node.parentId || typeof node.parentId !== 'string') {
        throw new BookmarkValidationError(`Node '${id}' must have a valid parentId.`);
      }
      const parent = nodes[node.parentId];
      if (!parent) {
        throw new BookmarkValidationError(`Node '${id}' references non-existent parent '${node.parentId}'.`);
      }
      if (parent.type !== 'folder') {
        throw new BookmarkValidationError(`Parent '${node.parentId}' of node '${id}' is not a folder.`);
      }
      if (!parent.children.includes(id)) {
        throw new BookmarkValidationError(`Parent '${node.parentId}' does not list '${id}' in its children.`);
      }
    }

    if (node.type === 'bookmark') {
      const bmNode = node as BookmarkItemNode;
      if (typeof bmNode.url !== 'string' || !bmNode.url.trim()) {
        throw new BookmarkValidationError(`Bookmark node '${id}' must have a non-empty url.`);
      }
    } else if (node.type === 'folder') {
      const folderNode = node as BookmarkFolderNode;
      if (!Array.isArray(folderNode.children)) {
        throw new BookmarkValidationError(`Folder node '${id}' must have a children array.`);
      }
      // Check for duplicate children in the same folder
      const childSet = new Set<string>();
      for (const childId of folderNode.children) {
        if (childSet.has(childId)) {
          throw new BookmarkValidationError(`Folder '${id}' contains duplicate child ID '${childId}'.`);
        }
        childSet.add(childId);
        if (!nodes[childId]) {
          throw new BookmarkValidationError(`Folder '${id}' references missing child '${childId}'.`);
        }
        if (nodes[childId].parentId !== id) {
          throw new BookmarkValidationError(
            `Child '${childId}' in folder '${id}' points to a different parentId '${nodes[childId].parentId}'.`
          );
        }
      }
    } else {
      throw new BookmarkValidationError(`Unknown node type '${(node as any).type}' for node '${id}'.`);
    }
  }

  // Detect cycles in folder hierarchy
  detectCycles(nodes);

  return obj as BookmarksData;
}

/**
 * Traverses from ROOT_NODE_ID and ensures all nodes are reachable without cycles.
 */
function detectCycles(nodes: Record<string, BookmarkNode>): void {
  const visited = new Set<string>();
  const activeStack = new Set<string>();

  function traverse(nodeId: string) {
    if (activeStack.has(nodeId)) {
      throw new BookmarkValidationError(`Cycle detected involving node '${nodeId}'.`);
    }
    if (visited.has(nodeId)) {
      return;
    }

    visited.add(nodeId);
    activeStack.add(nodeId);

    const node = nodes[nodeId];
    if (node && node.type === 'folder') {
      for (const childId of (node as BookmarkFolderNode).children) {
        traverse(childId);
      }
    }

    activeStack.delete(nodeId);
  }

  traverse(ROOT_NODE_ID);

  // Check for orphan nodes unreachable from root
  for (const id of Object.keys(nodes)) {
    if (!visited.has(id)) {
      throw new BookmarkValidationError(`Orphan node '${id}' is not reachable from '${ROOT_NODE_ID}'.`);
    }
  }
}

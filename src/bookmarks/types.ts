export const BOOKMARKS_STORE_KIND = 'bookmarks';
export const CURRENT_BOOKMARKS_SCHEMA_VERSION = 1;

export const ROOT_NODE_ID = 'root';
export const TOOLBAR_FOLDER_ID = 'toolbar';
export const OTHER_FOLDER_ID = 'other';

export type BookmarkNodeType = 'bookmark' | 'folder';

export interface BaseBookmarkNode {
  id: string;
  title: string;
  parentId: string | null;
  dateAdded: number;
  dateModified?: number;
}

export interface BookmarkItemNode extends BaseBookmarkNode {
  type: 'bookmark';
  url: string;
  favicon?: string;
}

export interface BookmarkFolderNode extends BaseBookmarkNode {
  type: 'folder';
  children: string[]; // Ordered list of child node IDs
}

export type BookmarkNode = BookmarkItemNode | BookmarkFolderNode;

export interface BookmarksBarPreferences {
  visible: boolean;
  showFavicons?: boolean;
}

export type LegacyMigrationStatus = 'pending' | 'completed' | 'not_applicable';

export interface BookmarksData {
  schemaVersion: number;
  profileId: string;
  revision: number;
  rootId: string;
  nodes: Record<string, BookmarkNode>;
  barPreferences: BookmarksBarPreferences;
  legacyMigration: LegacyMigrationStatus;
  lastUpdated: number;
}

export interface BookmarkCreateInput {
  type?: BookmarkNodeType;
  title: string;
  url?: string;
  parentId?: string; // Default to 'toolbar'
  index?: number; // Position in folder children
  favicon?: string;
  dateAdded?: number;
}

export interface BookmarkUpdateInput {
  title?: string;
  url?: string;
  favicon?: string;
}

export interface BookmarkMoveInput {
  id: string;
  targetParentId: string;
  index?: number; // Position in target parent children list
}

export interface BookmarkReorderInput {
  parentId: string;
  orderedChildIds: string[];
}

export interface BookmarkQueryResult {
  id: string;
  title: string;
  url?: string;
  type: BookmarkNodeType;
  parentId: string | null;
  folderPath?: string;
  favicon?: string;
  dateAdded: number;
}

export interface BookmarkMutationResult {
  success: boolean;
  revision: number;
  node?: BookmarkNode;
  error?: string;
}

export interface BookmarkBatchMutationResult {
  success: boolean;
  revision: number;
  nodes?: BookmarkNode[];
  skippedDuplicates?: number;
  error?: string;
}

export interface BookmarkTreeSnapshot {
  revision: number;
  rootId: string;
  nodes: Record<string, BookmarkNode>;
  barPreferences: BookmarksBarPreferences;
  lastUpdated: number;
}

export interface BookmarkImportSummary {
  added: number;
  skippedDuplicates: number;
  invalid: number;
  totalProcessed: number;
}

export interface BookmarkBarItemProjection {
  id: string;
  type: BookmarkNodeType;
  title: string;
  url?: string;
  favicon?: string;
  childCount?: number;
}

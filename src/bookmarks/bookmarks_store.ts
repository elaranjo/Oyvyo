import type { ProfileContext } from '../profiles/schemas';
import { ProfileStorageFactory, type ProfileStoreHandle } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import {
  BOOKMARKS_STORE_KIND,
  CURRENT_BOOKMARKS_SCHEMA_VERSION,
  type BookmarkCreateInput,
  type BookmarkItemNode,
  type BookmarkNode,
  type BookmarkMoveInput,
  type BookmarkMutationResult,
  type BookmarkBatchMutationResult,
  type BookmarkQueryResult,
  type BookmarkReorderInput,
  type BookmarkTreeSnapshot,
  type BookmarkUpdateInput,
  type BookmarksBarPreferences,
  type BookmarksData,
} from './types';
import { createDefaultBookmarksData, validateBookmarksData } from './schemas';
import { safeErrorNameForLog } from '../security/log_redaction';
import {
  addBookmarkNode,
  updateBookmarkNode,
  removeBookmarkNode,
  moveBookmarkNode,
  reorderBookmarkChildren,
  findBookmarkByUrl,
  queryBookmarks,
} from './bookmark_tree';

/**
 * Registers the Bookmarks store manifest with StoreManifestRegistry.
 */
export function registerBookmarksStoreManifest(): void {
  if (!storeManifestRegistry.hasStore(BOOKMARKS_STORE_KIND)) {
    storeManifestRegistry.registerStore({
      kind: BOOKMARKS_STORE_KIND,
      version: CURRENT_BOOKMARKS_SCHEMA_VERSION,
      minSupportedVersion: 1,
      description: 'Persistent, profile-scoped bookmarks tree and bar preferences store',
      validate: (data: unknown) => {
        try {
          validateBookmarksData(data);
          return true;
        } catch {
          return false;
        }
      },
      migrate: async (fromVersion: number, data: unknown) => {
        if (fromVersion === 1) return data;
        return data;
      },
    });
  }
}

export interface BookmarksStoreOptions {
  storageFactory: ProfileStorageFactory;
  profileContext: ProfileContext;
}

export class BookmarksStore {
  private storageFactory: ProfileStorageFactory;
  private profileContext: ProfileContext;
  private handle: ProfileStoreHandle<BookmarksData> | null = null;
  private inMemoryData: BookmarksData | null = null;
  private isClosed = false;

  constructor(options: BookmarksStoreOptions) {
    this.storageFactory = options.storageFactory;
    this.profileContext = options.profileContext;
    registerBookmarksStoreManifest();
  }

  public async initialize(): Promise<void> {
    if (this.isClosed) return;

    this.handle = await this.storageFactory.openStore<BookmarksData>(
      this.profileContext,
      BOOKMARKS_STORE_KIND,
      CURRENT_BOOKMARKS_SCHEMA_VERSION
    );

    try {
      const stored = await this.handle.read();
      if (stored) {
        this.inMemoryData = validateBookmarksData(stored);
      } else {
        // If Default profile, allow legacy migration pending
        const legacyPending = Boolean(this.profileContext.isDefault || this.profileContext.id === 'Default');
        this.inMemoryData = createDefaultBookmarksData(this.profileContext.id, legacyPending);
        await this.handle.write(this.inMemoryData);
      }
    } catch (err) {
      console.warn('[BookmarksStore] Failed to read store; resetting to default:', safeErrorNameForLog(err));
      this.inMemoryData = createDefaultBookmarksData(this.profileContext.id, false);
      try {
        await this.handle.write(this.inMemoryData);
      } catch {
        // In-memory fallback
      }
    }
  }

  private ensureData(): BookmarksData {
    if (!this.inMemoryData) {
      this.inMemoryData = createDefaultBookmarksData(this.profileContext.id, false);
    }
    return this.inMemoryData;
  }

  public getSnapshot(): BookmarkTreeSnapshot {
    const data = this.ensureData();
    return {
      revision: data.revision,
      rootId: data.rootId,
      nodes: JSON.parse(JSON.stringify(data.nodes)),
      barPreferences: { ...data.barPreferences },
      lastUpdated: data.lastUpdated,
    };
  }

  public getRawData(): BookmarksData {
    return JSON.parse(JSON.stringify(this.ensureData()));
  }

  public findByUrl(url: string): BookmarkItemNode | undefined {
    return findBookmarkByUrl(this.ensureData(), url);
  }

  public query(queryStr = ''): BookmarkQueryResult[] {
    return queryBookmarks(this.ensureData(), queryStr);
  }

  public async add(input: BookmarkCreateInput, baseRevision?: number): Promise<BookmarkMutationResult> {
    if (this.isClosed) throw new Error('Store is closed.');
    const data = this.ensureData();
    const { node, nextData } = addBookmarkNode(data, input, baseRevision);
    await this.persist(nextData);
    return { success: true, revision: nextData.revision, node };
  }

  /** Adds a prepared batch in one validated persistence write. */
  public async addMany(inputs: BookmarkCreateInput[], baseRevision?: number): Promise<BookmarkBatchMutationResult> {
    if (this.isClosed) throw new Error('Store is closed.');
    let nextData = this.ensureData();
    if (baseRevision !== undefined && baseRevision !== nextData.revision) {
      throw new Error(`Conflict: store revision is ${nextData.revision}, but baseRevision was ${baseRevision}.`);
    }
    const nodes: BookmarkNode[] = [];
    try {
      for (const input of inputs) {
        const result = addBookmarkNode(nextData, input, nextData.revision);
        nextData = result.nextData;
        nodes.push(result.node);
      }
      await this.persist(nextData);
      return { success: true, revision: nextData.revision, nodes };
    } catch (error) {
      return { success: false, revision: this.ensureData().revision, error: error instanceof Error ? error.message : String(error) };
    }
  }

  public async addFolderWithBookmarks(
    folder: BookmarkCreateInput,
    bookmarks: BookmarkCreateInput[],
    baseRevision?: number,
  ): Promise<BookmarkBatchMutationResult> {
    if (this.isClosed) throw new Error('Store is closed.');
    let nextData = this.ensureData();
    if (baseRevision !== undefined && baseRevision !== nextData.revision) {
      throw new Error(`Conflict: store revision is ${nextData.revision}, but baseRevision was ${baseRevision}.`);
    }
    const nodes: BookmarkNode[] = [];
    try {
      const folderResult = addBookmarkNode(nextData, { ...folder, type: 'folder' }, nextData.revision);
      nextData = folderResult.nextData;
      nodes.push(folderResult.node);
      if (folderResult.node.type !== 'folder') throw new Error('Batch folder creation returned a non-folder node.');
      for (const input of bookmarks) {
        const result = addBookmarkNode(nextData, { ...input, parentId: folderResult.node.id }, nextData.revision);
        nextData = result.nextData;
        nodes.push(result.node);
      }
      await this.persist(nextData);
      return { success: true, revision: nextData.revision, nodes };
    } catch (error) {
      return { success: false, revision: this.ensureData().revision, error: error instanceof Error ? error.message : String(error) };
    }
  }

  public async update(
    id: string,
    updates: BookmarkUpdateInput,
    baseRevision?: number
  ): Promise<BookmarkMutationResult> {
    if (this.isClosed) throw new Error('Store is closed.');
    const data = this.ensureData();
    const { node, nextData } = updateBookmarkNode(data, id, updates, baseRevision);
    await this.persist(nextData);
    return { success: true, revision: nextData.revision, node };
  }

  public async remove(id: string, baseRevision?: number): Promise<BookmarkMutationResult> {
    if (this.isClosed) throw new Error('Store is closed.');
    const data = this.ensureData();
    const nextData = removeBookmarkNode(data, id, baseRevision);
    await this.persist(nextData);
    return { success: true, revision: nextData.revision };
  }

  public async move(input: BookmarkMoveInput, baseRevision?: number): Promise<BookmarkMutationResult> {
    if (this.isClosed) throw new Error('Store is closed.');
    const data = this.ensureData();
    const nextData = moveBookmarkNode(data, input, baseRevision);
    await this.persist(nextData);
    return { success: true, revision: nextData.revision };
  }

  public async reorder(input: BookmarkReorderInput, baseRevision?: number): Promise<BookmarkMutationResult> {
    if (this.isClosed) throw new Error('Store is closed.');
    const data = this.ensureData();
    const nextData = reorderBookmarkChildren(data, input, baseRevision);
    await this.persist(nextData);
    return { success: true, revision: nextData.revision };
  }

  public async setBarPreferences(
    prefs: Partial<BookmarksBarPreferences>,
    baseRevision?: number
  ): Promise<BookmarkMutationResult> {
    if (this.isClosed) throw new Error('Store is closed.');
    const data = this.ensureData();
    if (baseRevision !== undefined && baseRevision !== data.revision) {
      throw new Error(`Conflict: store revision is ${data.revision}, but baseRevision was ${baseRevision}.`);
    }
    const nextData = JSON.parse(JSON.stringify(data)) as BookmarksData;
    nextData.barPreferences = { ...nextData.barPreferences, ...prefs };
    nextData.revision += 1;
    nextData.lastUpdated = Date.now();
    await this.persist(nextData);
    return { success: true, revision: nextData.revision };
  }

  public async completeLegacyMigration(updatedData: BookmarksData): Promise<void> {
    if (this.isClosed) throw new Error('Store is closed.');
    updatedData.legacyMigration = 'completed';
    updatedData.revision += 1;
    updatedData.lastUpdated = Date.now();
    validateBookmarksData(updatedData);
    await this.persist(updatedData);
  }

  private async persist(nextData: BookmarksData): Promise<void> {
    if (this.handle) {
      await this.handle.write(nextData);
    }
    this.inMemoryData = nextData;
  }

  public close(): void {
    this.isClosed = true;
    if (this.handle) {
      this.handle.close();
      this.handle = null;
    }
  }
}

import type { ProfileContext } from '../profiles/schemas';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { BookmarksStore } from './bookmarks_store';
import type {
  BookmarkCreateInput,
  BookmarkItemNode,
  BookmarkMoveInput,
  BookmarkMutationResult,
  BookmarkQueryResult,
  BookmarkReorderInput,
  BookmarkTreeSnapshot,
  BookmarkUpdateInput,
  BookmarksBarPreferences,
  BookmarksData,
} from './types';

export interface BookmarksServiceOptions {
  storageFactory: ProfileStorageFactory;
}

export class BookmarksService {
  private storageFactory: ProfileStorageFactory;
  private stores = new Map<string, BookmarksStore>();

  constructor(options: BookmarksServiceOptions) {
    this.storageFactory = options.storageFactory;
  }

  public async getStoreForContext(context: ProfileContext): Promise<BookmarksStore> {
    let store = this.stores.get(context.id);
    if (!store) {
      store = new BookmarksStore({
        storageFactory: this.storageFactory,
        profileContext: context,
      });
      await store.initialize();
      this.stores.set(context.id, store);
    }
    return store;
  }

  public notifySubscribers(context: ProfileContext, revision: number): void {
    const webContentsList = windowContextRegistry.getWebContentsForProfile(context.id);
    for (const wc of webContentsList) {
      try {
        if (!wc.isDestroyed()) {
          wc.send('bookmarks:changed', { profileId: context.id, revision });
        }
      } catch {
        // Ignore dead sender
      }
    }
  }

  public async getSnapshot(context: ProfileContext): Promise<BookmarkTreeSnapshot> {
    const store = await this.getStoreForContext(context);
    return store.getSnapshot();
  }

  public async getRawData(context: ProfileContext): Promise<BookmarksData> {
    const store = await this.getStoreForContext(context);
    return store.getRawData();
  }

  public async findByUrl(context: ProfileContext, url: string): Promise<BookmarkItemNode | undefined> {
    const store = await this.getStoreForContext(context);
    return store.findByUrl(url);
  }

  public async query(context: ProfileContext, queryStr: string): Promise<BookmarkQueryResult[]> {
    const store = await this.getStoreForContext(context);
    return store.query(queryStr);
  }

  public async add(
    context: ProfileContext,
    input: BookmarkCreateInput,
    baseRevision?: number
  ): Promise<BookmarkMutationResult> {
    const store = await this.getStoreForContext(context);
    const result = await store.add(input, baseRevision);
    if (result.success) {
      this.notifySubscribers(context, result.revision);
    }
    return result;
  }

  public async update(
    context: ProfileContext,
    id: string,
    updates: BookmarkUpdateInput,
    baseRevision?: number
  ): Promise<BookmarkMutationResult> {
    const store = await this.getStoreForContext(context);
    const result = await store.update(id, updates, baseRevision);
    if (result.success) {
      this.notifySubscribers(context, result.revision);
    }
    return result;
  }

  public async remove(
    context: ProfileContext,
    id: string,
    baseRevision?: number
  ): Promise<BookmarkMutationResult> {
    const store = await this.getStoreForContext(context);
    const result = await store.remove(id, baseRevision);
    if (result.success) {
      this.notifySubscribers(context, result.revision);
    }
    return result;
  }

  public async move(
    context: ProfileContext,
    input: BookmarkMoveInput,
    baseRevision?: number
  ): Promise<BookmarkMutationResult> {
    const store = await this.getStoreForContext(context);
    const result = await store.move(input, baseRevision);
    if (result.success) {
      this.notifySubscribers(context, result.revision);
    }
    return result;
  }

  public async reorder(
    context: ProfileContext,
    input: BookmarkReorderInput,
    baseRevision?: number
  ): Promise<BookmarkMutationResult> {
    const store = await this.getStoreForContext(context);
    const result = await store.reorder(input, baseRevision);
    if (result.success) {
      this.notifySubscribers(context, result.revision);
    }
    return result;
  }

  public async setBarPreferences(
    context: ProfileContext,
    prefs: Partial<BookmarksBarPreferences>,
    baseRevision?: number
  ): Promise<BookmarkMutationResult> {
    const store = await this.getStoreForContext(context);
    const result = await store.setBarPreferences(prefs, baseRevision);
    if (result.success) {
      this.notifySubscribers(context, result.revision);
    }
    return result;
  }

  public closeAll(): void {
    for (const store of this.stores.values()) {
      store.close();
    }
    this.stores.clear();
  }
}

import { logUiError } from './safe_error_log';

export interface Bookmark {
  id: string;
  title: string;
  url: string;
  parentId?: string;
  folder?: string;
  dateAdded?: number;
  favicon?: string;
}

export interface BookmarkFolder {
  id: string;
  name: string;
  parentId: string | null;
  children: string[];
  bookmarks: Bookmark[];
}

export interface BookmarksSnapshot {
  revision: number;
  rootId: string;
  nodes: Record<string, any>;
  barPreferences: { visible: boolean; showFavicons?: boolean };
  lastUpdated: number;
}

const STORAGE_KEY = 'abytu-bookmarks';
const BAR_VISIBLE_KEY = 'abytu-bookmarks-bar-visible';

export class BookmarkManager {
  private static cachedSnapshot: BookmarksSnapshot | null = null;
  private static isInitialized = false;

  /**
   * Initializes real-time listener and triggers one-time legacy migration handshake if needed.
   */
  static async initialize(): Promise<void> {
    if (this.isInitialized) return;
    this.isInitialized = true;

    if (window.electronBrowser?.onBookmarksChanged) {
      window.electronBrowser.onBookmarksChanged(async () => {
        await this.refresh();
      });
    }

    // Check for legacy localStorage items and migrate if present
    await this.performLegacyMigrationIfNeeded();
    await this.refresh();
  }

  private static async performLegacyMigrationIfNeeded(): Promise<void> {
    try {
      if (typeof localStorage === 'undefined') return;
      const stored = localStorage.getItem(STORAGE_KEY);
      const storedBarVisible = localStorage.getItem(BAR_VISIBLE_KEY);

      if (stored && window.electronBrowser?.migrateLegacyBookmarks) {
        const bookmarks = JSON.parse(stored);
        const barVisible = storedBarVisible !== null ? storedBarVisible === 'true' : true;

        const res = await window.electronBrowser.migrateLegacyBookmarks({
          bookmarks,
          barVisible,
        });

        if (res && res.success) {
          // Remove legacy keys only after successful migration confirmation
          localStorage.removeItem(STORAGE_KEY);
          localStorage.removeItem(BAR_VISIBLE_KEY);
        }
      }
    } catch (err) {
      logUiError('[BookmarkManager] Legacy migration check failed', err, 'warn');
    }
  }

  static async refresh(): Promise<BookmarksSnapshot | null> {
    if (window.electronBrowser?.getBookmarksSnapshot) {
      const res = await window.electronBrowser.getBookmarksSnapshot();
      if (res.success && res.snapshot) {
        this.cachedSnapshot = res.snapshot;
        window.dispatchEvent(
          new CustomEvent('bookmarks-updated', { detail: res.snapshot })
        );
        return res.snapshot;
      }
    }
    return this.cachedSnapshot;
  }

  static async getSnapshot(): Promise<BookmarksSnapshot | null> {
    if (!this.cachedSnapshot) {
      await this.refresh();
    }
    return this.cachedSnapshot;
  }

  static resetForTesting(): void {
    this.cachedSnapshot = null;
    this.isInitialized = false;
  }

  static isBarVisibleSync(): boolean {
    if (this.cachedSnapshot && this.cachedSnapshot.barPreferences) {
      return this.cachedSnapshot.barPreferences.visible !== false;
    }
    return true;
  }

  static async isBarVisible(): Promise<boolean> {
    const snap = await this.refresh();
    if (snap && snap.barPreferences) {
      return snap.barPreferences.visible !== false;
    }
    return true;
  }

  static async import(items: Array<{ title: string; url: string; folder?: string }>): Promise<number> {
    if (!Array.isArray(items) || items.length === 0) return 0;
    let added = 0;
    for (const item of items) {
      if (item.url && window.electronBrowser?.addBookmark) {
        await window.electronBrowser.addBookmark({
          title: item.title || item.url,
          url: item.url,
        });
        added++;
      }
    }
    return added;
  }

  static async setBarVisible(visible: boolean): Promise<void> {
    if (window.electronBrowser?.setBookmarkBarPreferences) {
      const snap = await this.refresh();
      await window.electronBrowser.setBookmarkBarPreferences(
        { visible },
        snap?.revision
      );
    }
  }

  static async getAll(): Promise<Bookmark[]> {
    const snap = await this.refresh();
    if (!snap || !snap.nodes) return [];

    const list: Bookmark[] = [];
    for (const node of Object.values(snap.nodes)) {
      if (node.type === 'bookmark') {
        const parent = snap.nodes[node.parentId];
        list.push({
          id: node.id,
          title: node.title,
          url: node.url,
          parentId: node.parentId,
          folder: parent ? parent.title : undefined,
          dateAdded: node.dateAdded,
          favicon: node.favicon,
        });
      }
    }
    return list;
  }

  static async findByUrl(url: string): Promise<Bookmark | null> {
    if (window.electronBrowser?.findBookmarkByUrl) {
      const res = await window.electronBrowser.findBookmarkByUrl(url);
      if (res.success && res.bookmark) {
        return {
          id: res.bookmark.id,
          title: res.bookmark.title,
          url: res.bookmark.url,
          parentId: res.bookmark.parentId,
          dateAdded: res.bookmark.dateAdded,
          favicon: res.bookmark.favicon,
        };
      }
    }
    return null;
  }

  static async add(bookmark: { title: string; url: string; parentId?: string; favicon?: string }): Promise<Bookmark | null> {
    if (window.electronBrowser?.addBookmark) {
      const snap = await this.refresh();
      const res = await window.electronBrowser.addBookmark(
        {
          title: bookmark.title,
          url: bookmark.url,
          parentId: bookmark.parentId || 'toolbar',
          favicon: bookmark.favicon,
        },
        snap?.revision
      );
      if (res.success && res.node) {
        await this.refresh();
        return res.node as Bookmark;
      }
    }
    return null;
  }

  static async addFolder(folder: { title: string; parentId?: string }): Promise<any | null> {
    if (window.electronBrowser?.addBookmark) {
      const snap = await this.refresh();
      const res = await window.electronBrowser.addBookmark(
        {
          type: 'folder',
          title: folder.title,
          parentId: folder.parentId || 'toolbar',
        },
        snap?.revision
      );
      if (res.success && res.node) {
        await this.refresh();
        return res.node;
      }
    }
    return null;
  }

  static async remove(id: string): Promise<boolean> {
    if (window.electronBrowser?.removeBookmark) {
      const snap = await this.refresh();
      const res = await window.electronBrowser.removeBookmark(id, snap?.revision);
      if (res.success) {
        await this.refresh();
        return true;
      }
    }
    return false;
  }

  static async update(id: string, updates: { title?: string; url?: string; favicon?: string }): Promise<boolean> {
    if (window.electronBrowser?.updateBookmark) {
      const snap = await this.refresh();
      const res = await window.electronBrowser.updateBookmark(id, updates, snap?.revision);
      if (res.success) {
        await this.refresh();
        return true;
      }
    }
    return false;
  }

  static async move(id: string, targetParentId: string, index?: number): Promise<boolean> {
    if (window.electronBrowser?.moveBookmark) {
      const snap = await this.refresh();
      const res = await window.electronBrowser.moveBookmark(
        { id, targetParentId, index },
        snap?.revision
      );
      if (res.success) {
        await this.refresh();
        return true;
      }
    }
    return false;
  }

  static async reorder(parentId: string, orderedChildIds: string[]): Promise<boolean> {
    if (window.electronBrowser?.reorderBookmarks) {
      const snap = await this.refresh();
      const res = await window.electronBrowser.reorderBookmarks(
        { parentId, orderedChildIds },
        snap?.revision
      );
      if (res.success) {
        await this.refresh();
        return true;
      }
    }
    return false;
  }

  static async search(query: string): Promise<Bookmark[]> {
    if (window.electronBrowser?.queryBookmarks) {
      const res = await window.electronBrowser.queryBookmarks(query);
      if (res.success && Array.isArray(res.results)) {
        return res.results
          .filter((r: any) => r.type === 'bookmark')
          .map((r: any) => ({
            id: r.id,
            title: r.title,
            url: r.url,
            parentId: r.parentId,
            dateAdded: r.dateAdded,
            favicon: r.favicon,
          }));
      }
    }
    const all = await this.getAll();
    const q = query.toLowerCase();
    return all.filter((b) => b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q));
  }
}

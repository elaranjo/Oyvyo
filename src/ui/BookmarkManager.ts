export interface Bookmark {
  id: string;
  title: string;
  url: string;
  folder?: string;
  dateAdded?: number;
  favicon?: string;
}

export interface BookmarkFolder {
  name: string;
  bookmarks: Bookmark[];
}

const STORAGE_KEY = 'abytu-bookmarks';
const BAR_VISIBLE_KEY = 'abytu-bookmarks-bar-visible';

export class BookmarkManager {
  static isBarVisible(): boolean {
    try {
      const stored = localStorage.getItem(BAR_VISIBLE_KEY);
      return stored !== null ? stored === 'true' : true;
    } catch {
      return true;
    }
  }

  static setBarVisible(visible: boolean): void {
    try {
      localStorage.setItem(BAR_VISIBLE_KEY, String(visible));
      window.dispatchEvent(new CustomEvent('bookmarks-bar-visibility-changed', { detail: visible }));
    } catch (error) {
      console.error('Error saving bookmark bar visibility:', error);
    }
  }

  static getAll(): Bookmark[] {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch (error) {
      console.error('Error loading bookmarks:', error);
      return [];
    }
  }

  static save(bookmarks: Bookmark[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(bookmarks));
    } catch (error) {
      console.error('Error saving bookmarks:', error);
    }
  }

  static add(bookmark: Omit<Bookmark, 'id'>): Bookmark {
    const bookmarks = this.getAll();
    const newBookmark: Bookmark = {
      ...bookmark,
      id: `bookmark-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      dateAdded: bookmark.dateAdded || Date.now(),
    };
    bookmarks.push(newBookmark);
    this.save(bookmarks);
    return newBookmark;
  }

  static remove(id: string): void {
    const bookmarks = this.getAll();
    const filtered = bookmarks.filter(b => b.id !== id);
    this.save(filtered);
  }

  static update(id: string, updates: Partial<Bookmark>): void {
    const bookmarks = this.getAll();
    const index = bookmarks.findIndex(b => b.id === id);
    if (index !== -1) {
      bookmarks[index] = { ...bookmarks[index], ...updates };
      this.save(bookmarks);
    }
  }

  static import(importedBookmarks: Array<{ title: string; url: string; folder?: string; dateAdded?: number }>): number {
    const existing = this.getAll();
    const existingUrls = new Set(existing.map(b => b.url));
    
    let importedCount = 0;
    for (const bookmark of importedBookmarks) {
      // Skip duplicates
      if (existingUrls.has(bookmark.url)) continue;
      
      this.add(bookmark);
      importedCount++;
    }
    
    return importedCount;
  }

  static getFolders(): BookmarkFolder[] {
    const bookmarks = this.getAll();
    const folderMap = new Map<string, Bookmark[]>();
    
    for (const bookmark of bookmarks) {
      const folder = bookmark.folder || 'Unsorted';
      if (!folderMap.has(folder)) {
        folderMap.set(folder, []);
      }
      folderMap.get(folder)!.push(bookmark);
    }
    
    return Array.from(folderMap.entries()).map(([name, bookmarks]) => ({
      name,
      bookmarks,
    }));
  }

  static search(query: string): Bookmark[] {
    const bookmarks = this.getAll();
    const lowerQuery = query.toLowerCase();
    return bookmarks.filter(b => 
      b.title.toLowerCase().includes(lowerQuery) ||
      b.url.toLowerCase().includes(lowerQuery)
    );
  }
}

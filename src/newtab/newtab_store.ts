import type { ProfileContext } from '../profiles/schemas';
import { ProfileStorageFactory, type ProfileStoreHandle } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import {
  CURRENT_NEWTAB_SCHEMA_VERSION,
  NEWTAB_STORE_KIND,
  type NewTabData,
  type NewTabPreferences,
  type NewTabShortcut,
} from './types';
import { createDefaultNewTabData, validateNewTabData } from './schemas';
import { safeErrorNameForLog } from '../security/log_redaction';

export function registerNewTabStoreManifest(): void {
  if (!storeManifestRegistry.hasStore(NEWTAB_STORE_KIND)) {
    storeManifestRegistry.registerStore({
      kind: NEWTAB_STORE_KIND,
      version: CURRENT_NEWTAB_SCHEMA_VERSION,
      minSupportedVersion: 1,
      description: 'Profile-scoped store for New Tab pinned shortcuts and section preferences',
      validate: (data: unknown) => {
        try {
          validateNewTabData(data);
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

export interface NewTabStoreOptions {
  storageFactory: ProfileStorageFactory;
  profileContext: ProfileContext;
}

export class NewTabStore {
  private storageFactory: ProfileStorageFactory;
  private profileContext: ProfileContext;
  private handle: ProfileStoreHandle<NewTabData> | null = null;
  private inMemoryData: NewTabData | null = null;
  private isClosed = false;

  constructor(options: NewTabStoreOptions) {
    this.storageFactory = options.storageFactory;
    this.profileContext = options.profileContext;
    registerNewTabStoreManifest();
  }

  public async initialize(): Promise<void> {
    if (this.isClosed) return;

    this.handle = await this.storageFactory.openStore<NewTabData>(
      this.profileContext,
      NEWTAB_STORE_KIND,
      CURRENT_NEWTAB_SCHEMA_VERSION
    );

    try {
      const stored = await this.handle.read();
      if (stored) {
        this.inMemoryData = validateNewTabData(stored);
      } else {
        this.inMemoryData = createDefaultNewTabData(this.profileContext.id);
        await this.handle.write(this.inMemoryData);
      }
    } catch (err) {
      console.warn('[NewTabStore] Failed to read store; using default:', safeErrorNameForLog(err));
      this.inMemoryData = createDefaultNewTabData(this.profileContext.id);
      try {
        await this.handle.write(this.inMemoryData);
      } catch {
        // In-memory fallback
      }
    }
  }

  private ensureData(): NewTabData {
    if (!this.inMemoryData) {
      this.inMemoryData = createDefaultNewTabData(this.profileContext.id);
    }
    return this.inMemoryData;
  }

  public getData(): NewTabData {
    return JSON.parse(JSON.stringify(this.ensureData()));
  }

  public async addShortcut(shortcut: { title: string; url: string; bookmarkId?: string; favicon?: string }, isCurrent: () => boolean = () => true): Promise<NewTabShortcut> {
    if (this.isClosed) throw new Error('Store is closed.');
    const data = this.ensureData();
    const nextData: NewTabData = JSON.parse(JSON.stringify(data));

    const id = `shortcut-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const newShortcut: NewTabShortcut = {
      id,
      title: shortcut.title.trim() || shortcut.url,
      url: shortcut.url.trim(),
      bookmarkId: shortcut.bookmarkId,
      favicon: shortcut.favicon,
      dateAdded: Date.now(),
    };

    nextData.shortcuts.push(newShortcut);
    nextData.revision += 1;
    nextData.lastUpdated = Date.now();

    validateNewTabData(nextData);
    await this.persist(nextData, isCurrent);
    return newShortcut;
  }

  public async removeShortcut(id: string, isCurrent: () => boolean = () => true): Promise<boolean> {
    if (this.isClosed) throw new Error('Store is closed.');
    const data = this.ensureData();
    const nextData: NewTabData = JSON.parse(JSON.stringify(data));

    const prevLen = nextData.shortcuts.length;
    nextData.shortcuts = nextData.shortcuts.filter((s) => s.id !== id);
    if (nextData.shortcuts.length === prevLen) return false;

    nextData.revision += 1;
    nextData.lastUpdated = Date.now();
    await this.persist(nextData, isCurrent);
    return true;
  }

  public async reorderShortcuts(orderedIds: string[], isCurrent: () => boolean = () => true): Promise<boolean> {
    if (this.isClosed) throw new Error('Store is closed.');
    const data = this.ensureData();
    const nextData: NewTabData = JSON.parse(JSON.stringify(data));

    const map = new Map(nextData.shortcuts.map((s) => [s.id, s]));
    const reordered: NewTabShortcut[] = [];

    for (const id of orderedIds) {
      const item = map.get(id);
      if (item) {
        reordered.push(item);
        map.delete(id);
      }
    }

    // Append any remaining unlisted shortcuts
    for (const remaining of map.values()) {
      reordered.push(remaining);
    }

    nextData.shortcuts = reordered;
    nextData.revision += 1;
    nextData.lastUpdated = Date.now();

    validateNewTabData(nextData);
    await this.persist(nextData, isCurrent);
    return true;
  }

  public async updatePreferences(prefs: Partial<NewTabPreferences>, isCurrent: () => boolean = () => true): Promise<NewTabPreferences> {
    if (this.isClosed) throw new Error('Store is closed.');
    const data = this.ensureData();
    const nextData: NewTabData = JSON.parse(JSON.stringify(data));

    nextData.preferences = {
      ...nextData.preferences,
      ...prefs,
    };
    nextData.revision += 1;
    nextData.lastUpdated = Date.now();

    validateNewTabData(nextData);
    await this.persist(nextData, isCurrent);
    return nextData.preferences;
  }

  private async persist(nextData: NewTabData, isCurrent: () => boolean = () => true): Promise<void> {
    if (!isCurrent()) throw new Error('UNAUTHORIZED_CONTEXT');
    this.inMemoryData = nextData;
    if (this.handle) {
      if (!isCurrent()) throw new Error('UNAUTHORIZED_CONTEXT');
      await this.handle.write(nextData);
    }
  }

  public close(): void {
    this.isClosed = true;
    if (this.handle) {
      this.handle.close();
      this.handle = null;
    }
  }
}

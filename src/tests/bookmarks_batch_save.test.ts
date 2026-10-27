import { describe, expect, it, beforeEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { BookmarksService } from '../bookmarks/bookmarks_service';
import type { ProfileContext } from '../profiles/schemas';

describe('batch save tabs as bookmarks', () => {
  let service: BookmarksService;
  const context: ProfileContext = { id: 'profile_batch_01', name: 'Batch', partition: 'persist:batch', isDefault: true, status: 'active' };

  beforeEach(() => {
    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-bookmark-batch-'));
    service = new BookmarksService({ storageFactory: new ProfileStorageFactory({ baseDir }) });
  });

  it('creates one ordered folder, omits private/internal/duplicate URLs and strips credentials', async () => {
    const result = await service.saveTabsAsFolder(context, [
      { url: 'https://user:secret@example.com/a', title: 'A' },
      { url: 'https://example.com/a', title: 'Duplicate' },
      { url: 'oyvyo://newtab', title: 'Internal' },
      { url: 'https://private.example', title: 'Private', private: true },
      { url: 'https://example.com/b', title: 'B' },
    ], 'Pesquisa');
    expect(result.success).toBe(true);
    expect(result.omitted).toBe(3);
    const snapshot = await service.getSnapshot(context);
    const folder = Object.values(snapshot.nodes).find((node) => node.type === 'folder' && node.title === 'Pesquisa') as any;
    expect(folder).toBeDefined();
    const bookmarks = folder.children.map((id: string) => snapshot.nodes[id]).filter((node: any) => node?.type === 'bookmark');
    expect(bookmarks.map((node: any) => node.url)).toEqual(['https://example.com/a', 'https://example.com/b']);
    expect(bookmarks.some((node: any) => node.url.includes('secret'))).toBe(false);
  });

  it('does not leak private profile data', async () => {
    const privateContext: ProfileContext = { ...context, id: 'profile_private_01', partition: 'private:batch' };
    const result = await service.saveTabsAsFolder(privateContext, [{ url: 'https://secret.example', title: 'Secret' }]);
    expect(result.success).toBe(false);
    expect(result.error).toBe('PRIVATE_CONTEXT');
  });
});

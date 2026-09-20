import { describe, it, expect } from 'vitest';
import {
  createDefaultBookmarksData,
  validateBookmarksData,
  BookmarkValidationError,
} from '../bookmarks/schemas';
import {
  ROOT_NODE_ID,
  TOOLBAR_FOLDER_ID,
  OTHER_FOLDER_ID,
} from '../bookmarks/types';

describe('Bookmarks Schema and Validation (Task 1.2)', () => {
  it('creates and validates a valid default BookmarksData structure', () => {
    const data = createDefaultBookmarksData('Default', true);
    expect(data.schemaVersion).toBe(1);
    expect(data.profileId).toBe('Default');
    expect(data.legacyMigration).toBe('pending');
    expect(data.nodes[ROOT_NODE_ID]).toBeDefined();
    expect(data.nodes[TOOLBAR_FOLDER_ID]).toBeDefined();
    expect(data.nodes[OTHER_FOLDER_ID]).toBeDefined();

    const validated = validateBookmarksData(data);
    expect(validated).toEqual(data);
  });

  it('rejects missing root or toolbar folders', () => {
    const data = createDefaultBookmarksData('Default');
    delete (data.nodes as any)[TOOLBAR_FOLDER_ID];
    expect(() => validateBookmarksData(data)).toThrow(BookmarkValidationError);
  });

  it('rejects duplicate child IDs in a folder', () => {
    const data = createDefaultBookmarksData('Default');
    (data.nodes[TOOLBAR_FOLDER_ID] as any).children = ['bm-1', 'bm-1'];
    data.nodes['bm-1'] = {
      id: 'bm-1',
      type: 'bookmark',
      title: 'Test',
      url: 'https://example.com',
      parentId: TOOLBAR_FOLDER_ID,
      dateAdded: Date.now(),
    };
    expect(() => validateBookmarksData(data)).toThrow(/duplicate child ID/);
  });

  it('rejects missing referenced children', () => {
    const data = createDefaultBookmarksData('Default');
    (data.nodes[TOOLBAR_FOLDER_ID] as any).children = ['missing-id'];
    expect(() => validateBookmarksData(data)).toThrow(/references missing child/);
  });

  it('rejects cycles in folder hierarchy', () => {
    const data = createDefaultBookmarksData('Default');
    data.nodes['folder-1'] = {
      id: 'folder-1',
      type: 'folder',
      title: 'Folder 1',
      parentId: 'folder-2',
      children: ['folder-2'],
      dateAdded: Date.now(),
    };
    data.nodes['folder-2'] = {
      id: 'folder-2',
      type: 'folder',
      title: 'Folder 2',
      parentId: 'folder-1',
      children: ['folder-1'], // Cycle: folder-1 -> folder-2 -> folder-1
      dateAdded: Date.now(),
    };
    (data.nodes[TOOLBAR_FOLDER_ID] as any).children = ['folder-1'];
    data.nodes['folder-1'].parentId = TOOLBAR_FOLDER_ID;
    // folder-1 child is folder-2, folder-2 parent is folder-1, folder-2 child is folder-1!
    // But folder-1 parent is toolbar. In detectCycles, ROOT -> toolbar -> folder-1 -> folder-2 -> folder-1 (cycle!)
    expect(() => validateBookmarksData(data)).toThrow(/points to a different parentId|Cycle detected/);
  });

  it('rejects unreachable orphan nodes', () => {
    const data = createDefaultBookmarksData('Default');
    data.nodes['orphan-bm'] = {
      id: 'orphan-bm',
      type: 'bookmark',
      title: 'Orphan',
      url: 'https://orphan.com',
      parentId: 'toolbar', // toolbar children does not include orphan-bm
      dateAdded: Date.now(),
    };
    expect(() => validateBookmarksData(data)).toThrow(/Parent 'toolbar' does not list 'orphan-bm'/);
  });
});

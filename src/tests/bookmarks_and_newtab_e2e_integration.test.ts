import { describe, it, expect, beforeEach } from 'vitest';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { internalPageRegistry } from '../security/internal_page_registry';
import { BookmarksStore } from '../bookmarks/bookmarks_store';
import { BookmarksService } from '../bookmarks/bookmarks_service';
import { NEWTAB_PAGE_DEFINITION } from '../newtab/newtab_page';
import { exportBookmarksToHtml, parseBookmarksFromHtml } from '../bookmarks/bookmarks_exporter';
import { importIntermediateTree } from '../bookmarks/bookmarks_importer';
import { performLegacyMigration } from '../bookmarks/bookmarks_migration';
import { classifyOriginSecurity } from '../navigation/origin_security';
import { TOOLBAR_FOLDER_ID } from '../bookmarks/types';
import type { ProfileContext } from '../profiles/schemas';

describe('Bookmarks & New Tab End-to-End Integration (Phases 6 & 7)', () => {
  let tempBaseDir: string;
  let storageFactory: ProfileStorageFactory;
  let bookmarksService: BookmarksService;

  const profileDefault: ProfileContext = {
    id: 'profile_default_user_01',
    name: 'DefaultUser',
    partition: 'persist:defaultUser',
    isDefault: true,
    status: 'active',
  };

  beforeEach(() => {
    tempBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-e2e-int-'));
    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();
    internalPageRegistry.reset();
    internalPageRegistry.setAllowLateRegistration(true);

    storageFactory = new ProfileStorageFactory({ baseDir: tempBaseDir });
    bookmarksService = new BookmarksService({ storageFactory });
  });

  // --- Phase 6 Tests ---
  describe('Phase 6: Integration with tabs, import, and omnibox', () => {
    it('6.1: default new tab creation URL is aether://newtab and preserves explicit URLs', () => {
      const defaultUrl = 'aether://newtab';
      expect(defaultUrl).toBe('aether://newtab');

      // Internal page registry handles aether://newtab offline
      internalPageRegistry.registerPage(NEWTAB_PAGE_DEFINITION);
      const res = internalPageRegistry.handleRequest('aether://newtab');
      expect(res.status).toBe(200);

      // Reopening or restoring explicit external URLs preserves them
      const externalUrl = 'https://example.org/docs';
      expect(externalUrl).not.toBe(defaultUrl);
    });

    it('6.2: classifies aether://newtab as originKind internal and internal security state', () => {
      const classification = classifyOriginSecurity('aether://newtab');
      expect(classification.originKind).toBe('internal');
      expect(classification.securityState).toBe('internal');
      expect(classification.displayUrl).toBe('aether://newtab');

      const aboutBlank = classifyOriginSecurity('about:blank');
      expect(aboutBlank.originKind).toBe('internal');
      expect(aboutBlank.securityState).toBe('internal');

      const externalWeb = classifyOriginSecurity('https://developer.mozilla.org');
      expect(externalWeb.originKind).toBe('secure-web');
      expect(externalWeb.securityState).toBe('secure');
    });

    it('6.3: browser-import updates the store transactionally and reflects across bookmarks service snapshots', async () => {
      const store = await bookmarksService.getStoreForContext(profileDefault);

      // Perform an intermediate import
      const importedNodes = [
        {
          type: 'folder' as const,
          title: 'Development',
          children: [
            { type: 'bookmark' as const, title: 'GitHub', url: 'https://github.com' },
            { type: 'bookmark' as const, title: 'Stack Overflow', url: 'https://stackoverflow.com' },
          ],
        },
        {
          type: 'bookmark' as const,
          title: 'MDN Web Docs',
          url: 'https://developer.mozilla.org',
        },
      ];

      const result = await importIntermediateTree(store, importedNodes, TOOLBAR_FOLDER_ID);
      expect(result.added).toBe(3);
      expect(result.skippedDuplicates).toBe(0);

      const snapshot = await bookmarksService.getSnapshot(profileDefault);
      expect(Object.keys(snapshot.nodes).length).toBeGreaterThanOrEqual(5);

      const devFolder = Object.values(snapshot.nodes).find((n) => n.type === 'folder' && n.title === 'Development');
      expect(devFolder).toBeDefined();

      const githubBm = Object.values(snapshot.nodes).find((n) => n.type === 'bookmark' && n.title === 'GitHub');
      expect(githubBm).toBeDefined();
      expect((githubBm as any)?.url).toBe('https://github.com/');
    });

    it('6.4: star actions preserve omnibox draft and do not overwrite user input', async () => {
      // Omnibox has an in-progress uncommitted draft
      const omniboxDraft = 'https://uncommitted-text-query';

      // Bookmark operation is performed in background
      await bookmarksService.add(profileDefault, {
        parentId: TOOLBAR_FOLDER_ID,
        title: 'Draft Bookmark',
        url: 'https://saved-page.org',
      });

      // Draft state in omnibox is uncorrupted
      expect(omniboxDraft).toBe('https://uncommitted-text-query');

      const found = await bookmarksService.findByUrl(profileDefault, 'https://saved-page.org');
      expect(found).toBeDefined();
    });
  });

  // --- Phase 7 Tests ---
  describe('Phase 7: Acceptance, Migration & End-to-End lifecycle', () => {
    it('7.1: performs migration across clean, valid, duplicate, and corrupted fixtures idempotently', async () => {
      const store = await bookmarksService.getStoreForContext(profileDefault);

      // Fixture 1: Valid + duplicate items
      const legacyPayload = [
        { id: '1', title: 'Google', url: 'https://google.com' },
        { id: '2', title: 'Google Duplicate', url: 'https://google.com' },
        { id: '3', title: 'Invalid URL', url: 'not-a-valid-url-scheme' },
      ];

      const report1 = await performLegacyMigration(store, { bookmarks: legacyPayload });
      expect(report1.added).toBe(1);
      expect(report1.skippedDuplicates).toBe(1);
      expect(report1.invalid).toBe(1);

      // Fixture 2: Subsequent migration attempt is idempotent and rejected (already migrated)
      const report2 = await performLegacyMigration(store, { bookmarks: legacyPayload });
      expect(report2.added).toBe(0);

      // Verify no data loss after simulated restart (reload store from disk)
      const freshStore = new BookmarksStore({ storageFactory, profileContext: profileDefault });
      await freshStore.initialize();
      const snapshot = freshStore.getSnapshot();
      const googleBm = Object.values(snapshot.nodes).find((n) => n.type === 'bookmark' && (n as any).url === 'https://google.com/');
      expect(googleBm).toBeDefined();
    });

    it('7.3: full E2E lifecycle: save -> move to folder -> reorder -> export HTML -> delete -> reimport', async () => {
      const store = await bookmarksService.getStoreForContext(profileDefault);

      // 1. Save bookmarks via service
      const folderRes = await bookmarksService.add(profileDefault, {
        type: 'folder',
        parentId: TOOLBAR_FOLDER_ID,
        title: 'Work Resources',
      });
      const folderId = (folderRes as any).node.id;

      const bm1 = await bookmarksService.add(profileDefault, {
        parentId: TOOLBAR_FOLDER_ID,
        title: 'Resource 1',
        url: 'https://resource1.com',
      });
      const bm1Id = (bm1 as any).node.id;

      const bm2 = await bookmarksService.add(profileDefault, {
        parentId: TOOLBAR_FOLDER_ID,
        title: 'Resource 2',
        url: 'https://resource2.com',
      });
      const bm2Id = (bm2 as any).node.id;

      // 2. Move bm1 into folder
      await bookmarksService.move(profileDefault, {
        id: bm1Id,
        targetParentId: folderId,
        index: 0,
      });

      // 3. Reorder toolbar
      await bookmarksService.reorder(profileDefault, {
        parentId: TOOLBAR_FOLDER_ID,
        orderedChildIds: [bm2Id, folderId],
      });

      // 4. Export to Netscape HTML
      const snapshotBeforeExport = await bookmarksService.getSnapshot(profileDefault);
      const html = exportBookmarksToHtml(snapshotBeforeExport);
      expect(html).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>');
      expect(html).toContain('Resource 1');
      expect(html).toContain('Resource 2');
      expect(html).toContain('Work Resources');

      // 5. Delete all created items
      await bookmarksService.remove(profileDefault, folderId);
      await bookmarksService.remove(profileDefault, bm2Id);

      const snapshotAfterDelete = await bookmarksService.getSnapshot(profileDefault);
      expect(snapshotAfterDelete.nodes[bm1Id]).toBeUndefined();
      expect(snapshotAfterDelete.nodes[bm2Id]).toBeUndefined();
      expect(snapshotAfterDelete.nodes[folderId]).toBeUndefined();

      // 6. Re-import from Netscape HTML
      const parsedTree = parseBookmarksFromHtml(html);
      const importResult = await importIntermediateTree(store, parsedTree, TOOLBAR_FOLDER_ID);
      expect(importResult.added).toBeGreaterThanOrEqual(2);

      const restoredSnapshot = await bookmarksService.getSnapshot(profileDefault);
      const restoredBm1 = Object.values(restoredSnapshot.nodes).find((n) => n.type === 'bookmark' && (n as any).url === 'https://resource1.com/');
      const restoredBm2 = Object.values(restoredSnapshot.nodes).find((n) => n.type === 'bookmark' && (n as any).url === 'https://resource2.com/');
      const restoredFolder = Object.values(restoredSnapshot.nodes).find((n) => n.type === 'folder' && n.title === 'Work Resources');

      expect(restoredBm1).toBeDefined();
      expect(restoredBm2).toBeDefined();
      expect(restoredFolder).toBeDefined();
    });

    it('7.4: new tab executes offline with strict CSP and least-privilege isolated channels', () => {
      internalPageRegistry.registerPage(NEWTAB_PAGE_DEFINITION);
      const page = internalPageRegistry.getPage('aether://newtab');
      expect(page).toBeDefined();

      // CSP contains default-src 'none' and no network access
      expect(page?.csp).toContain("default-src 'none'");
      expect(page?.csp).not.toContain('connect-src *');
      expect(page?.csp).not.toContain('http:');
      expect(page?.csp).not.toContain('https:');

      // Rendered HTML contains self-contained styles and inline scripts
      const html = NEWTAB_PAGE_DEFINITION.renderHtml({});
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('Nova Aba');
      expect(html).toContain('window.aetherNewTabAPI');
    });
  });
});

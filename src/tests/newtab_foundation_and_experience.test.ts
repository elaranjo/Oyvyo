import { describe, it, expect, beforeEach, vi } from 'vitest';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { internalPageRegistry } from '../security/internal_page_registry';
import { NewTabStore } from '../newtab/newtab_store';
import { NewTabService } from '../newtab/newtab_service';
import { NEWTAB_PAGE_DEFINITION } from '../newtab/newtab_page';
import type { ProfileContext } from '../profiles/schemas';

describe('New Tab Foundation & Experience (Phases 4 & 5)', () => {
  let tempBaseDir: string;
  let storageFactory: ProfileStorageFactory;

  const profileA: ProfileContext = {
    id: 'profile_tab_user_01',
    name: 'ProfileA',
    partition: 'persist:tabA',
    isDefault: true,
    status: 'active',
  };

  const profileB: ProfileContext = {
    id: 'profile_tab_user_02',
    name: 'ProfileB',
    partition: 'persist:tabB',
    isDefault: false,
    status: 'active',
  };

  beforeEach(() => {
    tempBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-newtab-test-'));
    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();
    internalPageRegistry.reset();
    internalPageRegistry.setAllowLateRegistration(true);

    storageFactory = new ProfileStorageFactory({ baseDir: tempBaseDir });
  });

  it('4.1: registers internal page descriptor for oyvyo://newtab and renders valid offline HTML', () => {
    internalPageRegistry.registerPage(NEWTAB_PAGE_DEFINITION);

    const page = internalPageRegistry.getPage('oyvyo://newtab');
    expect(page).toBeDefined();
    expect(page?.id).toBe('newtab');

    const res = internalPageRegistry.handleRequest('oyvyo://newtab');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/html');
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(internalPageRegistry.handleRequest('oyvyo://newtab/').status).toBe(200);
    const html = NEWTAB_PAGE_DEFINITION.renderHtml({});
    expect(html).toContain('<form id="search-form" class="search-box" role="search"');
    expect(html).toContain('id="search-submit" class="search-submit" type="submit"');
    expect(html).toContain("document.getElementById('search-submit').addEventListener('click'");
    expect(html).toContain('void startSearch();');
  });

  it('4.3 & 5.3: isolates shortcuts and preferences between two ProfileContexts', async () => {
    const storeA = new NewTabStore({ storageFactory, profileContext: profileA });
    const storeB = new NewTabStore({ storageFactory, profileContext: profileB });

    await storeA.initialize();
    await storeB.initialize();

    // Add shortcut in Profile A
    const scA = await storeA.addShortcut({
      title: 'Profile A Shortcut',
      url: 'https://site-a.com',
    });
    expect(scA.title).toBe('Profile A Shortcut');

    // Add shortcut in Profile B
    const scB = await storeB.addShortcut({
      title: 'Profile B Shortcut',
      url: 'https://site-b.com',
    });
    expect(scB.title).toBe('Profile B Shortcut');

    // Verify isolation
    const dataA = storeA.getData();
    const dataB = storeB.getData();

    expect(dataA.shortcuts.some((s) => s.title === 'Profile A Shortcut')).toBe(true);
    expect(dataA.shortcuts.some((s) => s.title === 'Profile B Shortcut')).toBe(false);

    expect(dataB.shortcuts.some((s) => s.title === 'Profile B Shortcut')).toBe(true);
    expect(dataB.shortcuts.some((s) => s.title === 'Profile A Shortcut')).toBe(false);

    // Reorder shortcuts
    const ids = dataA.shortcuts.map((s) => s.id).reverse();
    await storeA.reorderShortcuts(ids);
    expect(storeA.getData().shortcuts.map((s) => s.id)).toEqual(ids);

    // Remove shortcut
    await storeA.removeShortcut(scA.id);
    expect(storeA.getData().shortcuts.some((s) => s.id === scA.id)).toBe(false);

    storeA.close();
    storeB.close();
  });

  it('4.4 & 5.4: preference toggles persist and govern recent visits projection', async () => {
    const mockHistoryStore = {
      query: vi.fn(() => ({
        items: [
          { url: 'https://visit1.com', title: 'Visit 1', lastVisitTime: 1000 },
          { url: 'https://visit2.com', title: 'Visit 2', lastVisitTime: 2000 },
        ],
      })),
    };

    const mockHistoryService: any = {
      queryHistory: vi.fn(async () => mockHistoryStore.query()),
    };

    const serviceWithHistory = new NewTabService({
      storageFactory,
      historyService: mockHistoryService,
      getSearchEngineInfo: async () => ({ name: 'DuckDuckGo', searchUrl: 'https://duckduckgo.com/?q=' }),
    });

    const payload = await serviceWithHistory.getPagePayload(profileA);
    expect(payload.preferences.showRecent).toBe(true);
    expect(payload.recentVisits.length).toBe(2);
    expect(payload.searchEngineName).toBe('DuckDuckGo');

    // Toggle showRecent preference to false
    await serviceWithHistory.updatePreferences(profileA, { showRecent: false });
    const updatedPayload = await serviceWithHistory.getPagePayload(profileA);
    expect(updatedPayload.preferences.showRecent).toBe(false);
    expect(updatedPayload.recentVisits.length).toBe(0); // Recent visits not projected when disabled
  });

  it('does not project persistent history into a private new tab', async () => {
    const historyService: any = { queryHistory: vi.fn(async () => ({ items: [{ url: 'https://private-leak.test', title: 'Persistent visit' }] })) };
    const service = new NewTabService({ storageFactory, historyService });
    const privateProfile = { ...profileA, partition: 'private:session-alpha' };
    const payload = await service.getPagePayload(privateProfile);
    expect(payload.recentVisits).toEqual([]);
    expect(historyService.queryHistory).not.toHaveBeenCalled();
  });
});

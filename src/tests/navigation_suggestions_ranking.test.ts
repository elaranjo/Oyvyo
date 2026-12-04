import { describe, it, expect, vi } from 'vitest';
import { OmniboxSuggestionService, normalizeUrlForDeduplication, calculateMatchScore } from '../navigation/suggestions';
import type { ProfileContext } from '../profiles/schemas';
import type { SearchProvider } from '../profiles/settings_schemas';

describe('Omnibox Suggestions and Deterministic Ranking (Tasks 1.5, 3.1, 3.2, 3.3, 3.4)', () => {
  const profileContextA: ProfileContext = {
    id: 'ProfileA',
    name: 'Profile A',
    partition: 'persist:profile-a',
    isDefault: false,
    status: 'active',
  };

  const profileContextB: ProfileContext = {
    id: 'ProfileB',
    name: 'Profile B',
    partition: 'persist:profile-b',
    isDefault: false,
    status: 'active',
  };

  const defaultSearchProvider: SearchProvider = {
    id: 'google',
    name: 'Google',
    searchUrlTemplate: 'https://www.google.com/search?q={searchTerms}',
  };

  it('normalizes URLs correctly for deduplication', () => {
    expect(normalizeUrlForDeduplication('https://example.com/')).toBe('https://example.com');
    expect(normalizeUrlForDeduplication('https://example.com/path/')).toBe('https://example.com/path');
    expect(normalizeUrlForDeduplication('https://example.com/path?q=1')).toBe('https://example.com/path?q=1');
  });

  it('calculates deterministic match scores with exact > prefix > token ranking', () => {
    const candidateExact = { source: 'history' as const, title: 'GitHub', url: 'https://github.com' };
    const candidatePrefix = { source: 'history' as const, title: 'GitHub Documentation', url: 'https://github.com/docs' };
    const candidateSubstring = { source: 'history' as const, title: 'My Personal GitHub Repo', url: 'https://example.com/github' };

    const scoreExact = calculateMatchScore('github', candidateExact);
    const scorePrefix = calculateMatchScore('github', candidatePrefix);
    const scoreSubstring = calculateMatchScore('github', candidateSubstring);

    expect(scoreExact).toBeGreaterThan(scorePrefix);
    expect(scorePrefix).toBeGreaterThan(scoreSubstring);
  });

  it('combines open tabs, bookmarks, and history without cross-profile leakage', async () => {
    const suggestionService = new OmniboxSuggestionService({
      getOpenTabs: async (ctx) => {
        if (ctx.id === 'ProfileA') {
          return [{ id: 'tab-1', title: 'OpenTab in Profile A', url: 'https://profile-a.com/tab', favicon: 'icon-a' }];
        }
        return [{ id: 'tab-2', title: 'OpenTab in Profile B', url: 'https://profile-b.com/tab', favicon: 'icon-b' }];
      },
      getBookmarks: async (ctx) => {
        if (ctx.id === 'ProfileA') {
          return [{ title: 'Bookmark A', url: 'https://bookmark-a.com' }];
        }
        return [{ title: 'Bookmark B', url: 'https://bookmark-b.com' }];
      },
      getHistory: async (ctx) => {
        if (ctx.id === 'ProfileA') {
          return [{ title: 'History A', url: 'https://history-a.com', visitCount: 5 }];
        }
        return [{ title: 'History B', url: 'https://history-b.com', visitCount: 5 }];
      },
    });

    const resA = await suggestionService.getSuggestions(profileContextA, { query: 'profile', sequenceId: 1 }, defaultSearchProvider);
    expect(resA.suggestions.some((s) => s.url.includes('profile-a.com'))).toBe(true);
    expect(resA.suggestions.some((s) => s.url.includes('profile-b.com'))).toBe(false);

    const resB = await suggestionService.getSuggestions(profileContextB, { query: 'profile', sequenceId: 2 }, defaultSearchProvider);
    expect(resB.suggestions.some((s) => s.url.includes('profile-b.com'))).toBe(true);
    expect(resB.suggestions.some((s) => s.url.includes('profile-a.com'))).toBe(false);
  });

  it('degrades gracefully when optional sources (bookmarks, history) are absent or fail', async () => {
    const degradedService = new OmniboxSuggestionService({
      getOpenTabs: async () => [{ id: 't1', title: 'Vitest Guide', url: 'https://vitest.dev' }],
      // bookmarks and history undefined or throwing
      getHistory: async () => {
        throw new Error('History DB locked');
      },
    });

    const res = await degradedService.getSuggestions(profileContextA, { query: 'vitest', sequenceId: 1 }, defaultSearchProvider);
    expect(res.suggestions.length).toBeGreaterThan(0);
    expect(res.suggestions.some((s) => s.url === 'https://vitest.dev')).toBe(true);
    // Search item should always be present at the end
    expect(res.suggestions.some((s) => s.source === 'search')).toBe(true);
  });

  it('does not log private search data returned in a history source error', async () => {
    const secret = 'synthetic-private-search-43bd';
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const suggestionService = new OmniboxSuggestionService({ getHistory: async () => {
      throw new Error(`query failed for https://example.test/?token=${secret}`);
    } });
    try {
      await suggestionService.getSuggestions(profileContextA, { query: secret, sequenceId: 3 }, defaultSearchProvider);
      expect(warning).toHaveBeenCalledWith('[Omnibox] History suggestion query failed:', 'Error');
      expect(JSON.stringify(warning.mock.calls)).not.toContain(secret);
    } finally { warning.mockRestore(); }
  });

  it('deduplicates identical URLs favoring open-tab over bookmark and history', async () => {
    const duplicateService = new OmniboxSuggestionService({
      getOpenTabs: async () => [{ id: 'tab-1', title: 'React', url: 'https://react.dev' }],
      getBookmarks: async () => [{ title: 'React Documentation', url: 'https://react.dev/' }],
      getHistory: async () => [{ title: 'React Home', url: 'https://react.dev', visitCount: 10 }],
    });

    const res = await duplicateService.getSuggestions(profileContextA, { query: 'react', sequenceId: 1 }, defaultSearchProvider);
    const reactItems = res.suggestions.filter((s) => s.url.includes('react.dev'));
    expect(reactItems.length).toBe(1);
    expect(reactItems[0].source).toBe('open-tab');
    expect(reactItems[0].tabId).toBe('tab-1');
  });
});

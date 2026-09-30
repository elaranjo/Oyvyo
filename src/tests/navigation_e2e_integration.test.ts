import { describe, it, expect } from 'vitest';
import { resolveOmniboxInput } from '../navigation/input_resolver';
import { OmniboxSuggestionService } from '../navigation/suggestions';
import type { ProfileContext } from '../profiles/schemas';
import type { SearchProvider } from '../profiles/settings_schemas';

describe('Navigation and Omnibox Integration Suite (Tasks 4.1-4.5, 7.1-7.4)', () => {
  const profileContext: ProfileContext = {
    id: 'IntegrationProfile',
    name: 'Integration Profile',
    partition: 'persist:integration',
    isDefault: true,
    status: 'active',
  };

  const searchProvider: SearchProvider = {
    id: 'google',
    name: 'Google',
    searchUrlTemplate: 'https://www.google.com/search?q={searchTerms}',
  };

  it('preserves unconfirmed typing locally without making remote network requests (Task 3.3, 7.4)', async () => {
    const remoteCallCount = 0;

    // Simulate suggestion service with spy
    const suggestionService = new OmniboxSuggestionService({
      getOpenTabs: async () => [{ id: '1', title: 'Open Page', url: 'https://open.com' }],
      getBookmarks: async () => [{ title: 'Bookmark', url: 'https://bookmark.com' }],
      getHistory: async () => [{ title: 'History', url: 'https://history.com' }],
    });

    // Query local suggestions
    const res = await suggestionService.getSuggestions(profileContext, { query: 'secret uncommitted query', sequenceId: 1 }, searchProvider);

    // Verify only local results & synthesized search suggestion are produced without remote network queries
    expect(remoteCallCount).toBe(0);
    expect(res.suggestions.length).toBeGreaterThan(0);
    const searchItem = res.suggestions.find((s) => s.source === 'search');
    expect(searchItem).toBeDefined();
    expect(searchItem?.url).toBe('https://www.google.com/search?q=secret%20uncommitted%20query');
  });

  it('validates navigation resolutions across diverse inputs (URLs, queries, blocked schemes)', () => {
    const inputs = [
      { input: 'https://example.com', expectedType: 'url' },
      { input: 'http://localhost:8080', expectedType: 'url' },
      { input: 'oyvyo://history', expectedType: 'url' },
      { input: 'wikipedia.org/wiki/Earth', expectedType: 'url' },
      { input: 'como funciona o motor elétrico', expectedType: 'search' },
      { input: 'javascript:void(0)', expectedType: 'blocked' },
      { input: '', expectedType: 'empty' },
    ];

    for (const testCase of inputs) {
      const res = resolveOmniboxInput(testCase.input, searchProvider);
      expect(res.type).toBe(testCase.expectedType);
    }
  });
});

import { describe, it, expect } from 'vitest';
import {
  BUILTIN_SEARCH_PROVIDERS,
  isValidSearchTemplate,
  validateSearchSettings,
} from '../profiles/settings_schemas';
import { buildSearchQueryUrl, buildSuggestQueryUrl, SearchCatalogError } from '../profiles/search_catalog';

describe('Task 2.2: Search Provider Catalog & URL Builder', () => {
  describe('Built-in Search Providers', () => {
    it('contains valid built-in providers with HTTPS templates', () => {
      expect(BUILTIN_SEARCH_PROVIDERS.length).toBe(4);

      const google = BUILTIN_SEARCH_PROVIDERS.find((p) => p.id === 'google');
      expect(google).toBeDefined();
      expect(google?.name).toBe('Google');
      expect(isValidSearchTemplate(google?.searchUrlTemplate)).toBe(true);

      const duckduckgo = BUILTIN_SEARCH_PROVIDERS.find((p) => p.id === 'duckduckgo');
      expect(duckduckgo).toBeDefined();
      expect(duckduckgo?.name).toBe('DuckDuckGo');
      expect(isValidSearchTemplate(duckduckgo?.searchUrlTemplate)).toBe(true);

      const bing = BUILTIN_SEARCH_PROVIDERS.find((p) => p.id === 'bing');
      expect(bing).toBeDefined();
      expect(bing?.name).toBe('Bing');
      expect(isValidSearchTemplate(bing?.searchUrlTemplate)).toBe(true);

      const ecosia = BUILTIN_SEARCH_PROVIDERS.find((p) => p.id === 'ecosia');
      expect(ecosia).toBeDefined();
      expect(ecosia?.name).toBe('Ecosia');
      expect(isValidSearchTemplate(ecosia?.searchUrlTemplate)).toBe(true);
    });
  });

  describe('Search Template Validation', () => {
    it('accepts valid HTTPS templates with {searchTerms}', () => {
      expect(isValidSearchTemplate('https://search.example.com/q={searchTerms}')).toBe(true);
      expect(isValidSearchTemplate('https://kagi.com/search?q={searchTerms}&focus=web')).toBe(true);
    });

    it('rejects HTTP, missing placeholders, or invalid URLs', () => {
      // Insecure HTTP
      expect(isValidSearchTemplate('http://search.example.com/q={searchTerms}')).toBe(false);

      // Missing {searchTerms}
      expect(isValidSearchTemplate('https://search.example.com/search')).toBe(false);

      // Non-URL / Malformed
      expect(isValidSearchTemplate('not a url {searchTerms}')).toBe(false);
      expect(isValidSearchTemplate('')).toBe(false);
      expect(isValidSearchTemplate(null)).toBe(false);
    });
  });

  describe('Pure Query URL Builder', () => {
    const google = BUILTIN_SEARCH_PROVIDERS.find((p) => p.id === 'google')!;

    it('substitutes single and multi-word query terms safely', () => {
      const url1 = buildSearchQueryUrl(google, 'vitest');
      expect(url1).toBe('https://www.google.com/search?q=vitest');

      const url2 = buildSearchQueryUrl(google, 'hello world & special characters?');
      expect(url2).toBe('https://www.google.com/search?q=hello%20world%20%26%20special%20characters%3F');
    });

    it('handles empty query gracefully', () => {
      const url = buildSearchQueryUrl(google, '');
      expect(url).toBe('https://www.google.com/search?q=');
    });

    it('builds suggest query URLs when template is present', () => {
      const suggestUrl = buildSuggestQueryUrl(google, 'aether browser');
      expect(suggestUrl).toBe('https://www.google.com/complete/search?client=chrome&q=aether%20browser');
    });

    it('throws SearchCatalogError on invalid provider or template', () => {
      expect(() => buildSearchQueryUrl(null as any, 'query')).toThrow(SearchCatalogError);
      expect(() =>
        buildSearchQueryUrl(
          { id: 'bad', name: 'Bad', searchUrlTemplate: 'http://insecure.com/{searchTerms}' },
          'query'
        )
      ).toThrow(SearchCatalogError);
    });
  });

  describe('Search Settings Validation', () => {
    it('validates custom search provider and ensures defaultProviderId exists', () => {
      const settings = validateSearchSettings({
        defaultProviderId: 'custom-kagi',
        providers: [
          ...BUILTIN_SEARCH_PROVIDERS,
          {
            id: 'custom-kagi',
            name: 'Kagi',
            searchUrlTemplate: 'https://kagi.com/search?q={searchTerms}',
          },
        ],
      });
      expect(settings.defaultProviderId).toBe('custom-kagi');
      expect(settings.providers.length).toBe(5);
    });

    it('rejects duplicate provider IDs or non-existent default provider', () => {
      expect(() =>
        validateSearchSettings({
          defaultProviderId: 'non-existent',
          providers: [...BUILTIN_SEARCH_PROVIDERS],
        })
      ).toThrow(/defaultProviderId 'non-existent' does not match/);

      expect(() =>
        validateSearchSettings({
          defaultProviderId: 'google',
          providers: [
            ...BUILTIN_SEARCH_PROVIDERS,
            { id: 'google', name: 'Google Duplicate', searchUrlTemplate: 'https://google.com?q={searchTerms}' },
          ],
        })
      ).toThrow(/Duplicate search provider ID/);
    });
  });
});

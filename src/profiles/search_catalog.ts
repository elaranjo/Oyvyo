import type { SearchProvider } from './settings_schemas';
import { isValidSearchTemplate } from './settings_schemas';

export class SearchCatalogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SearchCatalogError';
  }
}

/**
 * Pure function that generates a complete search query URL from a provider template.
 * Substitutes '{searchTerms}' with the URI-encoded search query string.
 * Strictly adheres to pure contract execution without importing omnibox or navigation code.
 */
export function buildSearchQueryUrl(provider: SearchProvider, query: string): string {
  if (!provider) {
    throw new SearchCatalogError('Cannot build search URL without a valid SearchProvider.');
  }

  if (!isValidSearchTemplate(provider.searchUrlTemplate)) {
    throw new SearchCatalogError(`Provider '${provider.name}' has an invalid searchUrlTemplate.`);
  }

  const trimmedQuery = query ? query.trim() : '';
  const encodedTerms = encodeURIComponent(trimmedQuery);
  return provider.searchUrlTemplate.replace('{searchTerms}', encodedTerms);
}

/**
 * Pure function that generates a suggest query URL from a provider template if available.
 */
export function buildSuggestQueryUrl(provider: SearchProvider, query: string): string | null {
  if (!provider || !provider.suggestUrlTemplate) {
    return null;
  }

  if (!isValidSearchTemplate(provider.suggestUrlTemplate)) {
    return null;
  }

  const trimmedQuery = query ? query.trim() : '';
  const encodedTerms = encodeURIComponent(trimmedQuery);
  return provider.suggestUrlTemplate.replace('{searchTerms}', encodedTerms);
}

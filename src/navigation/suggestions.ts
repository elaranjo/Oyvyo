import type { ProfileContext } from '../profiles/schemas';
import type { SearchProvider } from '../profiles/settings_schemas';
import type { OmniboxSuggestion, SuggestionQueryRequest, SuggestionQueryResponse, SuggestionSource } from './types';
import { formatDisplayUrl } from './origin_security';
import { formatSearchUrl } from './input_resolver';
import { safeErrorNameForLog } from '../security/log_redaction';

export interface SuggestionCandidate {
  source: SuggestionSource;
  title: string;
  url: string;
  favicon?: string;
  tabId?: string;
  visitCount?: number;
  lastVisited?: number;
}

export interface SuggestionSourcesProvider {
  getOpenTabs?: (context: ProfileContext) => Promise<Array<{ id: string; title: string; url: string; favicon?: string }>>;
  getBookmarks?: (context: ProfileContext) => Promise<Array<{ title: string; url: string; favicon?: string }>>;
  getHistory?: (context: ProfileContext, query: string, limit: number) => Promise<Array<{ title: string; url: string; favicon?: string; visitCount?: number; lastVisited?: number }>>;
}

/**
 * Normalizes a URL for deduplication.
 */
export function normalizeUrlForDeduplication(url: string): string {
  try {
    const parsed = new URL(url);
    let path = parsed.pathname;
    if (path === '/') {
      path = '';
    } else if (path.endsWith('/') && path.length > 1) {
      path = path.slice(0, -1);
    }
    return `${parsed.protocol}//${parsed.host}${path}${parsed.search}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

/**
 * Calculates match score between query and candidate title/url.
 * Higher score = higher ranking.
 */
export function calculateMatchScore(query: string, candidate: SuggestionCandidate): number {
  const q = query.trim().toLowerCase();
  const title = (candidate.title || '').toLowerCase();
  const url = (candidate.url || '').toLowerCase();
  const { host, displayUrl } = formatDisplayUrl(candidate.url);
  const hostLower = host.toLowerCase();
  const displayLower = displayUrl.toLowerCase();

  let baseScore = 0;

  // Source base weights
  switch (candidate.source) {
    case 'open-tab':
      baseScore = 400;
      break;
    case 'bookmark':
      baseScore = 300;
      break;
    case 'history':
      baseScore = 200;
      break;
    case 'search':
      baseScore = 100;
      break;
  }

  // Exact matches
  if (url === q || displayLower === q) {
    return baseScore + 500;
  }
  if (hostLower === q) {
    return baseScore + 400;
  }
  if (title === q) {
    return baseScore + 350;
  }

  // Prefix matches
  if (hostLower.startsWith(q) || displayLower.startsWith(q)) {
    return baseScore + 250;
  }
  if (title.startsWith(q)) {
    return baseScore + 200;
  }

  // Substring matches
  if (displayLower.includes(q)) {
    return baseScore + 150;
  }
  if (title.includes(q)) {
    return baseScore + 100;
  }

  // Token matches
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 0) {
    const allTokensMatch = tokens.every((t) => title.includes(t) || displayLower.includes(t));
    if (allTokensMatch) {
      return baseScore + 80;
    }
  }

  // Recency and frequency boosters for history
  if (candidate.visitCount) {
    baseScore += Math.min(candidate.visitCount * 2, 40);
  }

  return baseScore;
}

export class OmniboxSuggestionService {
  constructor(private sourcesProvider: SuggestionSourcesProvider) {}

  public async getSuggestions(
    context: ProfileContext,
    request: SuggestionQueryRequest,
    searchProvider?: SearchProvider
  ): Promise<SuggestionQueryResponse> {
    const { query, sequenceId } = request;
    const limit = request.limit ?? 8;
    const trimmed = query.trim();

    if (!trimmed) {
      return {
        query,
        sequenceId,
        suggestions: [],
      };
    }

    const candidates: SuggestionCandidate[] = [];

    // 1. Query open tabs concurrently
    if (this.sourcesProvider.getOpenTabs) {
      try {
        const tabs = await this.sourcesProvider.getOpenTabs(context);
        for (const t of tabs) {
          if (t.url && (t.url.toLowerCase().includes(trimmed.toLowerCase()) || t.title.toLowerCase().includes(trimmed.toLowerCase()))) {
            candidates.push({
              source: 'open-tab',
              title: t.title || t.url,
              url: t.url,
              favicon: t.favicon,
              tabId: t.id,
            });
          }
        }
      } catch (err) {
        // Source failure should not break whole suggestion service
        console.warn('[Omnibox] Open tabs suggestion query failed:', safeErrorNameForLog(err));
      }
    }

    // 2. Query bookmarks concurrently
    if (this.sourcesProvider.getBookmarks) {
      try {
        const bookmarks = await this.sourcesProvider.getBookmarks(context);
        for (const b of bookmarks) {
          if (b.url && (b.url.toLowerCase().includes(trimmed.toLowerCase()) || b.title.toLowerCase().includes(trimmed.toLowerCase()))) {
            candidates.push({
              source: 'bookmark',
              title: b.title || b.url,
              url: b.url,
              favicon: b.favicon,
            });
          }
        }
      } catch (err) {
        console.warn('[Omnibox] Bookmarks suggestion query failed:', safeErrorNameForLog(err));
      }
    }

    // 3. Query history concurrently
    if (this.sourcesProvider.getHistory) {
      try {
        const historyItems = await this.sourcesProvider.getHistory(context, trimmed, 20);
        for (const h of historyItems) {
          candidates.push({
            source: 'history',
            title: h.title || h.url,
            url: h.url,
            favicon: h.favicon,
            visitCount: h.visitCount,
            lastVisited: h.lastVisited,
          });
        }
      } catch (err) {
        console.warn('[Omnibox] History suggestion query failed:', safeErrorNameForLog(err));
      }
    }

    // 4. Deduplicate candidates by normalized URL (preserving open-tab > bookmark > history)
    const sourcePriority: Record<SuggestionSource, number> = {
      'open-tab': 4,
      bookmark: 3,
      history: 2,
      search: 1,
    };

    const deduplicatedMap = new Map<string, SuggestionCandidate>();
    for (const c of candidates) {
      const norm = normalizeUrlForDeduplication(c.url);
      const existing = deduplicatedMap.get(norm);
      if (!existing || sourcePriority[c.source] > sourcePriority[existing.source]) {
        deduplicatedMap.set(norm, c);
      }
    }

    // 5. Score and sort deduplicated candidates
    const scoredSuggestions: OmniboxSuggestion[] = Array.from(deduplicatedMap.values())
      .map((c, index) => {
        const score = calculateMatchScore(trimmed, c);
        const { displayUrl } = formatDisplayUrl(c.url);
        return {
          id: `sug-${c.source}-${index}-${c.url}`,
          source: c.source,
          title: c.title,
          url: c.url,
          displayUrl,
          score,
          tabId: c.tabId,
          favicon: c.favicon,
        };
      })
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        // Deterministic secondary sort
        return a.url.localeCompare(b.url);
      });

    // 6. Append search provider action item
    const searchUrlResult = formatSearchUrl(trimmed, searchProvider);
    const providerName = searchProvider?.name || 'Google';
    const searchSuggestion: OmniboxSuggestion = {
      id: `sug-search-${trimmed}`,
      source: 'search',
      title: `Pesquisar por "${trimmed}" no ${providerName}`,
      url: searchUrlResult.url || `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`,
      displayUrl: `Pesquisa ${providerName}`,
      score: 50,
    };

    const finalSuggestions = scoredSuggestions.slice(0, limit - 1);
    finalSuggestions.push(searchSuggestion);

    return {
      query,
      sequenceId,
      suggestions: finalSuggestions,
    };
  }
}

import type { WebContents } from 'electron';
import type { FindInPageOptions, FindResult } from './types';

export interface TabFindState {
  tabId: string;
  query: string;
  activeRequestId: number | null;
  activeMatchOrdinal: number;
  matches: number;
  matchCase: boolean;
}

export class FindSessionManager {
  private sessions = new Map<string, TabFindState>();
  private activeFindTabId: string | null = null;

  public startFind(
    tabId: string,
    webContents: WebContents,
    options: FindInPageOptions
  ): number | null {
    if (!webContents || (typeof webContents.isDestroyed === 'function' && webContents.isDestroyed())) {
      return null;
    }

    const text = options.text.trim();
    if (!text) {
      this.stopFind(tabId, webContents, 'clearSelection');
      return null;
    }

    const state = this.sessions.get(tabId) || {
      tabId,
      query: text,
      activeRequestId: null,
      activeMatchOrdinal: 0,
      matches: 0,
      matchCase: !!options.matchCase,
    };

    const isNewQuery = state.query !== text || state.matchCase !== !!options.matchCase;
    state.query = text;
    state.matchCase = !!options.matchCase;

    const findOptions = {
      forward: options.forward !== false,
      findNext: isNewQuery ? false : (options.findNext !== false),
      matchCase: state.matchCase,
    };

    try {
      const requestId = webContents.findInPage(text, findOptions);
      state.activeRequestId = requestId;
      this.sessions.set(tabId, state);
      this.activeFindTabId = tabId;
      return requestId;
    } catch {
      console.warn('[FindSession] Find request failed.', { code: 'native_find_failed' });
      return null;
    }
  }

  public findNext(tabId: string, webContents: WebContents, forward = true): number | null {
    const state = this.sessions.get(tabId);
    if (!state || !state.query) return null;

    return this.startFind(tabId, webContents, {
      text: state.query,
      forward,
      matchCase: state.matchCase,
      findNext: true,
    });
  }

  public stopFind(
    tabId: string,
    webContents?: WebContents | null,
    action: 'clearSelection' | 'keepSelection' | 'activateSelection' = 'clearSelection'
  ): boolean {
    const state = this.sessions.get(tabId);
    if (state) {
      this.sessions.delete(tabId);
    }
    if (this.activeFindTabId === tabId) {
      this.activeFindTabId = null;
    }

    if (webContents && typeof webContents.isDestroyed === 'function' && !webContents.isDestroyed() && typeof (webContents as any).stopFindInPage === 'function') {
      try {
        webContents.stopFindInPage(action);
        return true;
      } catch {
        console.warn('[FindSession] Stop request failed.', { code: 'native_find_stop_failed' });
      }
    }
    return false;
  }

  public handleFoundInPage(
    tabId: string,
    result: {
      requestId: number;
      activeMatchOrdinal: number;
      matches: number;
      finalUpdate?: boolean;
    }
  ): FindResult | null {
    const state = this.sessions.get(tabId);
    if (!state) return null;

    // Ignore out-of-order or stale requests
    if (state.activeRequestId !== null && result.requestId < state.activeRequestId) {
      return null;
    }

    state.activeMatchOrdinal = result.activeMatchOrdinal;
    state.matches = result.matches;

    return {
      tabId,
      requestId: result.requestId,
      activeMatchOrdinal: result.activeMatchOrdinal,
      matches: result.matches,
      finalUpdate: result.finalUpdate,
    };
  }

  public getSession(tabId: string): TabFindState | undefined {
    return this.sessions.get(tabId);
  }

  public getActiveFindTabId(): string | null {
    return this.activeFindTabId;
  }

  public clearAll(): void {
    this.sessions.clear();
    this.activeFindTabId = null;
  }
}

export const findSessionManager = new FindSessionManager();

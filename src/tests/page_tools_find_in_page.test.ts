import { describe, it, expect, vi, beforeEach } from 'vitest';
import { findSessionManager } from '../tools/find_session';

describe('Find in Page Session Management (Task 2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findSessionManager.clearAll();
  });

  it('2.1: manages find session with request IDs and discards stale out-of-order results', () => {
    const mockWebContents = {
      isDestroyed: () => false,
      findInPage: vi.fn().mockImplementation((text) => (text === 'first' ? 10 : 20)),
      stopFindInPage: vi.fn(),
    };

    const req1 = findSessionManager.startFind('tab-1', mockWebContents as any, { text: 'first' });
    expect(req1).toBe(10);

    const req2 = findSessionManager.startFind('tab-1', mockWebContents as any, { text: 'second' });
    expect(req2).toBe(20);

    // Stale result from req 10 should be discarded (returns null)
    const staleResult = findSessionManager.handleFoundInPage('tab-1', {
      requestId: 10,
      activeMatchOrdinal: 1,
      matches: 5,
    });
    expect(staleResult).toBeNull();

    // Fresh result from req 20 should be accepted
    const freshResult = findSessionManager.handleFoundInPage('tab-1', {
      requestId: 20,
      activeMatchOrdinal: 2,
      matches: 3,
      finalUpdate: true,
    });
    expect(freshResult).toEqual({
      tabId: 'tab-1',
      requestId: 20,
      activeMatchOrdinal: 2,
      matches: 3,
      finalUpdate: true,
    });
  });

  it('2.2: supports next and previous matching navigation', () => {
    const mockWebContents = {
      isDestroyed: () => false,
      findInPage: vi.fn().mockReturnValue(30),
      stopFindInPage: vi.fn(),
    };

    findSessionManager.startFind('tab-1', mockWebContents as any, { text: 'search term' });

    findSessionManager.findNext('tab-1', mockWebContents as any, true);
    expect(mockWebContents.findInPage).toHaveBeenCalledWith('search term', {
      forward: true,
      findNext: true,
      matchCase: false,
    });

    findSessionManager.findNext('tab-1', mockWebContents as any, false);
    expect(mockWebContents.findInPage).toHaveBeenCalledWith('search term', {
      forward: false,
      findNext: true,
      matchCase: false,
    });
  });

  it('2.3 & 2.4: closes find session and stops highlighting on stopFind', () => {
    const mockWebContents = {
      isDestroyed: () => false,
      findInPage: vi.fn().mockReturnValue(1),
      stopFindInPage: vi.fn(),
    };

    findSessionManager.startFind('tab-1', mockWebContents as any, { text: 'term' });
    expect(findSessionManager.getActiveFindTabId()).toBe('tab-1');

    findSessionManager.stopFind('tab-1', mockWebContents as any, 'clearSelection');
    expect(mockWebContents.stopFindInPage).toHaveBeenCalledWith('clearSelection');
    expect(findSessionManager.getActiveFindTabId()).toBeNull();
    expect(findSessionManager.getSession('tab-1')).toBeUndefined();
  });
});

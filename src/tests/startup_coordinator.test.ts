import { describe, it, expect, beforeEach } from 'vitest';
import {
  StartupCoordinator,
  type NewTabProvider,
  type SessionRestoreProvider,
} from '../profiles/startup_coordinator';
import { DEFAULT_BROWSER_SETTINGS, type BrowserDefaultSettings } from '../profiles/settings_schemas';
import type { ProfileContext } from '../profiles/schemas';

describe('Task 3.1, 3.2, 3.3: Startup Orchestration & Fallbacks', () => {
  let coordinator: StartupCoordinator;
  const mockContext: ProfileContext = Object.freeze({
    id: 'prof_test_context_12345678',
    name: 'Test Profile',
    partition: 'persist:prof_test_context_12345678',
    isDefault: true,
    status: 'active',
  });

  beforeEach(() => {
    coordinator = new StartupCoordinator();
  });

  describe('Mode: new-tab', () => {
    it('dispatches new tab request to registered provider', async () => {
      const openedUrls: Array<{ context: ProfileContext; url?: string }> = [];
      const mockNewTab: NewTabProvider = {
        openNewTab: async (ctx, url) => {
          openedUrls.push({ context: ctx, url });
        },
      };

      coordinator.registerNewTabProvider(mockNewTab);

      const settings: BrowserDefaultSettings = {
        ...DEFAULT_BROWSER_SETTINGS,
        startup: { mode: 'new-tab', homePages: [] },
      };

      const result = await coordinator.dispatchStartup(mockContext, settings);
      expect(result.mode).toBe('new-tab');
      expect(result.resolvedAction).toBe('new-tab');
      expect(openedUrls.length).toBe(1);
      expect(openedUrls[0].context.id).toBe(mockContext.id);
      expect(openedUrls[0].url).toBeUndefined();
    });
  });

  describe('Mode: home-pages', () => {
    it('opens all configured home pages in exact order', async () => {
      const openedUrls: string[] = [];
      const mockNewTab: NewTabProvider = {
        openNewTab: async (_ctx, url) => {
          if (url) openedUrls.push(url);
        },
      };

      coordinator.registerNewTabProvider(mockNewTab);

      const settings: BrowserDefaultSettings = {
        ...DEFAULT_BROWSER_SETTINGS,
        startup: {
          mode: 'home-pages',
          homePages: [
            'https://news.ycombinator.com',
            'https://github.com',
            'https://developer.mozilla.org',
          ],
        },
      };

      const result = await coordinator.dispatchStartup(mockContext, settings);
      expect(result.mode).toBe('home-pages');
      expect(result.resolvedAction).toBe('home-pages');
      expect(result.urlsOpened).toEqual([
        'https://news.ycombinator.com',
        'https://github.com',
        'https://developer.mozilla.org',
      ]);
      expect(openedUrls).toEqual([
        'https://news.ycombinator.com',
        'https://github.com',
        'https://developer.mozilla.org',
      ]);
    });
  });

  describe('Mode: restore & fallbacks', () => {
    it('falls back to new-tab when SessionRestoreProvider is absent', async () => {
      const openedUrls: string[] = [];
      const mockNewTab: NewTabProvider = {
        openNewTab: async () => {
          openedUrls.push('new-tab');
        },
      };

      coordinator.registerNewTabProvider(mockNewTab);
      // Notice: sessionRestoreProvider is NOT registered

      const settings: BrowserDefaultSettings = {
        ...DEFAULT_BROWSER_SETTINGS,
        startup: { mode: 'restore', homePages: [] },
      };

      const result = await coordinator.dispatchStartup(mockContext, settings);
      expect(result.mode).toBe('restore');
      expect(result.resolvedAction).toBe('restore-fallback-new-tab');
      expect(result.fallbackReason).toContain('Session restore provider not registered');
      expect(openedUrls.length).toBe(1);
    });

    it('restores session when SessionRestoreProvider succeeds with tabs', async () => {
      const mockRestore: SessionRestoreProvider = {
        restoreSession: async () => {
          return { success: true, restoredCount: 5 };
        },
      };

      coordinator.registerSessionRestoreProvider(mockRestore);

      const settings: BrowserDefaultSettings = {
        ...DEFAULT_BROWSER_SETTINGS,
        startup: { mode: 'restore', homePages: [] },
      };

      const result = await coordinator.dispatchStartup(mockContext, settings);
      expect(result.mode).toBe('restore');
      expect(result.resolvedAction).toBe('restore');
      expect(result.restoredCount).toBe(5);
    });

    it('falls back to new-tab when SessionRestoreProvider returns 0 restored tabs', async () => {
      const openedUrls: string[] = [];
      coordinator.registerNewTabProvider({
        openNewTab: async () => {
          openedUrls.push('fallback-tab');
        },
      });

      coordinator.registerSessionRestoreProvider({
        restoreSession: async () => {
          return { success: true, restoredCount: 0 };
        },
      });

      const settings: BrowserDefaultSettings = {
        ...DEFAULT_BROWSER_SETTINGS,
        startup: { mode: 'restore', homePages: [] },
      };

      const result = await coordinator.dispatchStartup(mockContext, settings);
      expect(result.mode).toBe('restore');
      expect(result.resolvedAction).toBe('restore-fallback-new-tab');
      expect(result.fallbackReason).toContain('No previous session tabs found');
      expect(openedUrls.length).toBe(1);
    });

    it('falls back to new-tab when SessionRestoreProvider throws an error', async () => {
      const openedUrls: string[] = [];
      coordinator.registerNewTabProvider({
        openNewTab: async () => {
          openedUrls.push('fallback-tab');
        },
      });

      coordinator.registerSessionRestoreProvider({
        restoreSession: async () => {
          throw new Error('Database disk I/O failure');
        },
      });

      const settings: BrowserDefaultSettings = {
        ...DEFAULT_BROWSER_SETTINGS,
        startup: { mode: 'restore', homePages: [] },
      };

      const result = await coordinator.dispatchStartup(mockContext, settings);
      expect(result.mode).toBe('restore');
      expect(result.resolvedAction).toBe('restore-fallback-new-tab');
      expect(result.fallbackReason).toContain('Database disk I/O failure');
      expect(openedUrls.length).toBe(1);
    });
  });
});

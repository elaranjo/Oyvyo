import { ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import type { ProfileContext } from '../profiles/schemas';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { ProfileSettingsService, ProfileStorageFactory, ProfileRegistry } from '../profiles';
import {
  BUILTIN_SEARCH_PROVIDERS,
  type BrowserDefaultSettings,
  type SearchProvider,
} from '../profiles/settings_schemas';
import type { OmniboxSuggestionService } from './suggestions';
import type {
  NavigationCommandPayload,
  NavigationCommandResult,
  NavigationSnapshot,
  SuggestionQueryRequest,
  SuggestionQueryResponse,
} from './types';
import { getNavigableUrl, resolveOmniboxInput } from './input_resolver';
import {
  getActiveTabId,
  getActiveTabIdForWindow,
  getTabWindowIdForWebContents,
  getBrowserTabs,
  getMainWindow,
  navigateTab,
} from '../main/tabs';

function resolveEffectiveSearchProvider(settings?: BrowserDefaultSettings): SearchProvider {
  if (!settings || !settings.search || !Array.isArray(settings.search.providers) || settings.search.providers.length === 0) {
    return BUILTIN_SEARCH_PROVIDERS[0];
  }
  const found = settings.search.providers.find((p) => p.id === settings.search.defaultProviderId);
  return found || settings.search.providers[0] || BUILTIN_SEARCH_PROVIDERS[0];
}

function resolveEffectiveHomePages(settings?: BrowserDefaultSettings): string[] {
  if (settings?.startup?.homePages && settings.startup.homePages.length > 0) {
    return settings.startup.homePages;
  }
  return ['https://www.google.com'];
}

export interface NavigationServiceOptions {
  suggestionService: OmniboxSuggestionService;
  profileSettingsService?: ProfileSettingsService;
}

export class NavigationIpcManager {
  private isRegistered = false;
  private settingsService: ProfileSettingsService;

  constructor(private options: NavigationServiceOptions) {
    if (options.profileSettingsService) {
      this.settingsService = options.profileSettingsService;
    } else {
      const registry = new ProfileRegistry();
      const storageFactory = new ProfileStorageFactory();
      this.settingsService = new ProfileSettingsService(registry, storageFactory);
    }
  }

  public registerHandlers(): void {
    if (this.isRegistered) return;
    this.isRegistered = true;

    // 1. Get active tab navigation snapshot
    ipcMain.handle(
      'navigation:get-snapshot',
      async (event: IpcMainInvokeEvent, tabId?: string): Promise<{ snapshot: NavigationSnapshot | null }> => {
        const win = getMainWindow();
        if (!win || event.sender.id !== win.webContents.id) {
          // Verify sender
          const context = windowContextRegistry.getContextForSender(event.sender);
          if (!context) {
            throw new Error('Unauthorized navigation snapshot query: sender context not registered.');
          }
        }

        const tabs = getBrowserTabs();
        const senderWindowId = getTabWindowIdForWebContents(event.sender) ?? undefined;
        const targetId = tabId || getActiveTabIdForWindow(senderWindowId) || getActiveTabId();
        if (!targetId) return { snapshot: null };
        const tab = tabs.get(targetId);
        const senderContext = windowContextRegistry.getContextForSender(event.sender);
        const targetContext = tab?.view?.webContents ? windowContextRegistry.getContextForSender(tab.view.webContents) : undefined;
        if (senderContext && targetContext && (senderContext.id !== targetContext.id || senderContext.partition !== targetContext.partition)) {
          throw new Error('Unauthorized navigation snapshot query for target context.');
        }
        return { snapshot: (tab as any)?.snapshot || null };
      }
    );

    // 2. Get omnibox suggestions
    ipcMain.handle(
      'navigation:get-suggestions',
      async (event: IpcMainInvokeEvent, request: SuggestionQueryRequest): Promise<SuggestionQueryResponse> => {
        const win = getMainWindow();
        const defaultContext: ProfileContext = {
          id: 'default',
          name: 'Default',
          partition: 'persist:default',
          isDefault: true,
          status: 'active',
        };

        const context: ProfileContext =
          windowContextRegistry.getContextForSender(event.sender) ||
          (win ? windowContextRegistry.getContextForWindow(win) : null) ||
          defaultContext;

        try {
          let effectiveSearch;
          try {
            const settings = await this.settingsService.getSettings(context);
            effectiveSearch = resolveEffectiveSearchProvider(settings);
          } catch {
            // fallback to default built-in search provider
          }
          return await this.options.suggestionService.getSuggestions(context, request, effectiveSearch);
        } catch (err) {
          console.warn('[NavigationIPC] Failed to fetch suggestions:', err);
          return {
            query: request.query,
            sequenceId: request.sequenceId,
            suggestions: [],
          };
        }
      }
    );

    // 3. Execute navigation command
    ipcMain.handle(
      'navigation:execute-command',
      async (event: IpcMainInvokeEvent, payload: NavigationCommandPayload): Promise<NavigationCommandResult> => {
        const win = getMainWindow();
        if (!win || event.sender.id !== win.webContents.id) {
          const context = windowContextRegistry.getContextForSender(event.sender);
          if (!context) {
            return {
              success: false,
              command: payload.command,
              error: 'Unauthorized navigation command execution: sender context not registered.',
            };
          }
        }

        // Prefer the sender's registered context even when the sender belongs
        // to a secondary window. Falling back to the main window here would
        // let navigation commands resolve profile-scoped settings against the
        // wrong collection after a same-profile window transfer.
        const context =
          windowContextRegistry.getContextForSender(event.sender) ||
          (win ? windowContextRegistry.getContextForWindow(win) : null);
        const tabs = getBrowserTabs();
        const senderWindowId = getTabWindowIdForWebContents(event.sender) ?? undefined;
        const targetId = payload.tabId || getActiveTabIdForWindow(senderWindowId) || getActiveTabId();
        const targetTab = targetId ? tabs.get(targetId) : undefined;
        const senderContext = windowContextRegistry.getContextForSender(event.sender) ?? context;
        const targetContext = targetTab?.view?.webContents ? windowContextRegistry.getContextForSender(targetTab.view.webContents) : undefined;
        if (targetContext && senderContext && (targetContext.id !== senderContext.id || targetContext.partition !== senderContext.partition)) {
          return { success: false, command: payload.command, tabId: targetId ?? undefined, error: 'UNAUTHORIZED_CONTEXT' };
        }

        switch (payload.command) {
          case 'navigate': {
            if (!targetTab) {
              return { success: false, command: 'navigate', error: 'No active tab to navigate.' };
            }
            if (typeof payload.url !== 'string' || !payload.url.trim()) {
              return { success: false, command: 'navigate', error: 'Missing navigation target URL.' };
            }

            let effectiveSearch;
            if (context) {
              try {
                const settings = await this.settingsService.getSettings(context);
                effectiveSearch = resolveEffectiveSearchProvider(settings);
              } catch (err) {
                // fallback to default search provider
              }
            }

            const resolution = resolveOmniboxInput(payload.url, effectiveSearch);
            if (resolution.type === 'blocked') {
              return {
                success: false,
                command: 'navigate',
                error: resolution.errorReason || 'Navigation blocked.',
              };
            }
            const targetUrl = getNavigableUrl(resolution);
            if (!targetUrl) {
              return { success: false, command: 'navigate', error: 'Missing navigation target URL.' };
            }

            const navigation = await navigateTab(targetTab.id, targetUrl);
            if (navigation.success) return { success: true, command: 'navigate', tabId: targetTab.id };
            else {
              const message = navigation.error || 'Navigation failed.';
              console.warn('[NavigationIPC] Load URL failed:', {
                tabId: targetTab.id,
                resolvedTargetPresent: Boolean(targetUrl),
                error: message,
              });
              return {
                success: false,
                command: 'navigate',
                tabId: targetTab.id,
                error: message,
              };
            }
          }

          case 'back': {
            if (!targetTab) return { success: false, command: 'back', error: 'No active tab.' };
            const wc = targetTab.view.webContents;
            if (wc.canGoBack()) {
              wc.goBack();
              return { success: true, command: 'back', tabId: targetTab.id };
            }
            return { success: false, command: 'back', error: 'Cannot go back.' };
          }

          case 'forward': {
            if (!targetTab) return { success: false, command: 'forward', error: 'No active tab.' };
            const wc = targetTab.view.webContents;
            if (wc.canGoForward()) {
              wc.goForward();
              return { success: true, command: 'forward', tabId: targetTab.id };
            }
            return { success: false, command: 'forward', error: 'Cannot go forward.' };
          }

          case 'reload': {
            if (!targetTab) return { success: false, command: 'reload', error: 'No active tab.' };
            targetTab.view.webContents.reload();
            return { success: true, command: 'reload', tabId: targetTab.id };
          }

          case 'stop': {
            if (!targetTab) return { success: false, command: 'stop', error: 'No active tab.' };
            targetTab.view.webContents.stop();
            return { success: true, command: 'stop', tabId: targetTab.id };
          }

          case 'home': {
            if (!targetTab) return { success: false, command: 'home', error: 'No active tab.' };
            let homeUrl = 'https://www.google.com';
            if (context) {
              try {
                const settings = await this.settingsService.getSettings(context);
                const homePages = resolveEffectiveHomePages(settings);
                if (homePages.length > 0 && homePages[0]) {
                  homeUrl = homePages[0];
                }
              } catch {
                // fallback
              }
            }
            const targetUrl = getNavigableUrl(resolveOmniboxInput(homeUrl));
            if (!targetUrl) {
              return { success: false, command: 'home', tabId: targetTab.id, error: 'A página inicial configurada é inválida.' };
            }
            const navigation = await navigateTab(targetTab.id, targetUrl);
            if (navigation.success) return { success: true, command: 'home', tabId: targetTab.id };
            else {
              return {
                success: false,
                command: 'home',
                tabId: targetTab.id,
                error: navigation.error || 'Navigation failed.',
              };
            }
          }

          case 'focus-location': {
            const senderWindow = windowContextRegistry.getWindowForSender(event.sender);
            if (senderWindow && !senderWindow.isDestroyed()) {
              senderWindow.webContents.send('navigation:focus-location');
            } else if (win && !win.isDestroyed()) {
              win.webContents.send('navigation:focus-location');
            }
            return { success: true, command: 'focus-location' };
          }

          default:
            return {
              success: false,
              command: payload.command,
              error: `Unknown navigation command '${(payload as any).command}'.`,
            };
        }
      }
    );
  }
}

import { ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';
import { safeErrorNameForLog } from '../security/log_redaction';
import { ProfileSettingsService, ProfileStorageFactory, ProfileRegistry } from '../profiles';
import {
  BUILTIN_SEARCH_PROVIDERS,
  type BrowserDefaultSettings,
  type SearchProvider,
} from '../profiles/settings_schemas';
import type { OmniboxSuggestionService } from './suggestions';
import type {
  NavigationCommand,
  NavigationCommandPayload,
  NavigationCommandResult,
  NavigationSnapshot,
  SuggestionQueryRequest,
  SuggestionQueryResponse,
} from './types';
import { getNavigableUrl, resolveOmniboxInput } from './input_resolver';
import {
  getActiveTabIdForWindow,
  getTabWindowIdForWebContents,
  getBrowserTabs,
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
        const caller = resolveTrustedBrowserCaller(event);
        if (!caller) return { snapshot: null };
        const { sender, context: senderContext } = caller;
        const tabs = getBrowserTabs();
        const senderWindowId = getTabWindowIdForWebContents(sender);
        if (!senderWindowId) return { snapshot: null };
        const targetId = tabId || getActiveTabIdForWindow(senderWindowId) || undefined;
        if (!targetId) return { snapshot: null };
        const tab = tabs.get(targetId);
        const targetContext = tab?.view?.webContents ? windowContextRegistry.getContextForSender(tab.view.webContents) : undefined;
        if (!tab || tab.windowId !== senderWindowId || !targetContext || senderContext.id !== targetContext.id || senderContext.partition !== targetContext.partition) return { snapshot: null };
        return { snapshot: (tab as any)?.snapshot || null };
      }
    );

    // 2. Get omnibox suggestions
    ipcMain.handle(
      'navigation:get-suggestions',
      async (event: IpcMainInvokeEvent, request: SuggestionQueryRequest): Promise<SuggestionQueryResponse> => {
        const caller = resolveTrustedBrowserCaller(event);
        const isValidRequest = Boolean(
          request &&
          typeof request === 'object' &&
          !Array.isArray(request) &&
          Object.keys(request).every((key) => ['query', 'sequenceId', 'limit'].includes(key)) &&
          typeof request.query === 'string' &&
          request.query.length <= 2048 &&
          Number.isSafeInteger(request.sequenceId) &&
          request.sequenceId >= 0 &&
          (request.limit === undefined || (Number.isSafeInteger(request.limit) && request.limit >= 1 && request.limit <= 100))
        );
        if (!isValidRequest) {
          return {
            query: typeof request?.query === 'string' ? request.query.slice(0, 2048) : '',
            sequenceId: Number.isSafeInteger(request?.sequenceId) && request.sequenceId >= 0 ? request.sequenceId : 0,
            suggestions: [],
          };
        }
        if (!caller) {
          return { query: request.query, sequenceId: request.sequenceId, suggestions: [] };
        }
        const { context } = caller;

        try {
          let effectiveSearch;
          try {
            const settings = await this.settingsService.getSettings(context);
            effectiveSearch = resolveEffectiveSearchProvider(settings);
          } catch {
            // fallback to default built-in search provider
          }
          const currentCaller = resolveTrustedBrowserCaller(event);
          if (
            !currentCaller ||
            currentCaller.sender !== caller.sender ||
            currentCaller.window !== caller.window ||
            currentCaller.context.id !== context.id ||
            currentCaller.context.partition !== context.partition
          ) {
            return { query: request.query, sequenceId: request.sequenceId, suggestions: [] };
          }
          return await this.options.suggestionService.getSuggestions(context, request, effectiveSearch);
        } catch (err) {
          console.warn('[NavigationIPC] Failed to fetch suggestions:', safeErrorNameForLog(err));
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
        const caller = resolveTrustedBrowserCaller(event);
        const allowedCommands = new Set(['navigate', 'back', 'forward', 'reload', 'stop', 'home', 'focus-location']);
        if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !allowedCommands.has((payload as any).command)) {
          return { success: false, command: (payload as any)?.command, error: 'INVALID_ARGUMENT' };
        }
        const command = (payload as any).command as string;
        const allowedKeys = command === 'navigate'
          ? ['command', 'tabId', 'url']
          : command === 'focus-location'
            ? ['command']
            : ['command', 'tabId'];
        if (Object.keys(payload as object).some((key) => !allowedKeys.includes(key))) {
          return { success: false, command: command as NavigationCommand, error: 'INVALID_ARGUMENT' };
        }
        if (
          ((payload as any).tabId !== undefined && (typeof (payload as any).tabId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test((payload as any).tabId))) ||
          ((payload as any).url !== undefined && (typeof (payload as any).url !== 'string' || (payload as any).url.length > 8192))
        ) {
          return { success: false, command: payload.command, error: 'INVALID_ARGUMENT' };
        }
        if (!caller) return { success: false, command: payload.command, error: 'UNAUTHORIZED_CONTEXT' };
        const { sender, context: senderContext } = caller;

        // Prefer the sender's registered context even when the sender belongs
        // to a secondary window. Falling back to the main window here would
        // let navigation commands resolve profile-scoped settings against the
        // wrong collection after a same-profile window transfer.
        const context = senderContext;
        const tabs = getBrowserTabs();
        const senderWindowId = getTabWindowIdForWebContents(sender);
        const targetId = payload.tabId || (senderWindowId ? getActiveTabIdForWindow(senderWindowId) : null);
        const targetTab = targetId ? tabs.get(targetId) : undefined;
        const targetContext = targetTab?.view?.webContents ? windowContextRegistry.getContextForSender(targetTab.view.webContents) : undefined;
        if (!senderWindowId || !targetTab || targetTab.windowId !== senderWindowId || !targetContext || targetContext.id !== senderContext.id || targetContext.partition !== senderContext.partition) {
          return { success: false, command: payload.command, tabId: targetId ?? undefined, error: 'UNAUTHORIZED_CONTEXT' };
        }

        // Settings lookups can yield to the event loop. Re-resolve the live
        // sender and target after that boundary so a closed, transferred, or
        // replaced tab cannot receive a delayed navigation command.
        const targetIsStillOwned = (): boolean => {
          const currentCaller = resolveTrustedBrowserCaller(event);
          const currentTab = getBrowserTabs().get(targetTab.id);
          const currentTabContext = currentTab?.view?.webContents
            ? windowContextRegistry.getContextForSender(currentTab.view.webContents)
            : undefined;
          return Boolean(
            currentCaller &&
            currentCaller.window === caller.window &&
            currentCaller.context.id === senderContext.id &&
            currentCaller.context.partition === senderContext.partition &&
            currentTab === targetTab &&
            currentTab.windowId === senderWindowId &&
            currentTab.view?.webContents &&
            !currentTab.view.webContents.isDestroyed() &&
            currentTabContext?.id === senderContext.id &&
            currentTabContext.partition === senderContext.partition
          );
        };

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

            if (!targetIsStillOwned()) {
              return { success: false, command: 'navigate', tabId: targetTab.id, error: 'TARGET_CHANGED' };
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
                error: 'Navigation failed; details are omitted to avoid logging URL data.',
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
            if (!targetIsStillOwned()) {
              return { success: false, command: 'home', tabId: targetTab.id, error: 'TARGET_CHANGED' };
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
            const caller = resolveTrustedBrowserCaller(event);
            if (!caller) return { success: false, command: 'focus-location', error: 'UNAUTHORIZED_CONTEXT' };
            caller.window.webContents.send('navigation:focus-location');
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

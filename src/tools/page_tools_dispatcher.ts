import fs from 'fs';
import path from 'path';
import { dialog, clipboard } from 'electron';
import type { WebContents, Input } from 'electron';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { getActiveTabIdForWindow, getBrowserTabs, getTabWindowIdForWebContents, getWindowRefForTab } from '../main/tabs';
import type { BrowserTab } from '../main/tabs';
import { zoomStore } from './zoom_store';
import { findSessionManager } from './find_session';
import {
  clampZoomLevel,
  getNextZoomLevel,
  extractCanonicalOrigin,
} from './types';
import type {
  PageToolCommandId,
  CommandResult,
  FindInPageOptions,
  ZoomState,
  PrintOptions,
  PrintToPdfOptions,
  SavePageOptions,
  SharePayload,
} from './types';
import { buildNativeContextMenu } from './context_menu';
import { ProfileStorageFactory } from '../profiles/storage_factory';

export function getProfileDefaultZoom(profileId: string): number {
  try {
    const factory = new ProfileStorageFactory();
    let settingsFile: string;
    try {
      settingsFile = factory.getStoreFilePath(profileId, 'browser-settings');
    } catch {
      settingsFile = path.join(process.cwd(), 'user_data', 'profiles', profileId, 'browser-settings.json');
    }
    if (fs.existsSync(settingsFile)) {
      const raw = fs.readFileSync(settingsFile, 'utf-8');
      const parsed = JSON.parse(raw);
      const zoom = parsed?.data?.appearance?.defaultZoomLevel ?? parsed?.appearance?.defaultZoomLevel;
      if (typeof zoom === 'number' && !Number.isNaN(zoom)) {
        return clampZoomLevel(zoom);
      }
    }
  } catch {
    // Ignore fallback to 1.0
  }
  return 1.0;
}

export class PageToolsDispatcher {
  private agentBusy = false;
  private agentMode: 'USER' | 'AI' = 'USER';

  public setAgentStatus(busy: boolean, mode: 'USER' | 'AI'): void {
    this.agentBusy = busy;
    this.agentMode = mode;
  }

  public isAgentControlActive(): boolean {
    return this.agentBusy || this.agentMode === 'AI';
  }

  private isSameLiveTarget(
    sender: WebContents,
    tab: BrowserTab,
    webContents: WebContents,
    ownerWindow: ReturnType<typeof getWindowRefForTab>,
    profileId: string,
    partition: string | undefined,
  ): boolean {
    if (sender.isDestroyed() || webContents.isDestroyed()) return false;
    const currentTab = getBrowserTabs().get(tab.id);
    const context = windowContextRegistry.getContextForSender(sender);
    if (currentTab !== tab || currentTab.view?.webContents !== webContents ||
      currentTab.profileId !== profileId || currentTab.partition !== partition ||
      context?.id !== profileId || (context.partition !== undefined && context.partition !== partition)) return false;

    const senderWindowId = getTabWindowIdForWebContents(sender);
    if (senderWindowId && tab.windowId && senderWindowId !== tab.windowId) return false;
    if (!ownerWindow || ownerWindow.isDestroyed() || getWindowRefForTab(tab.id) !== ownerWindow) return false;
    return true;
  }

  /**
   * Resolves ProfileContext and active BrowserTab for a given sender or main window.
   */
  public resolveActiveContext(sender?: WebContents | null): {
    tab: BrowserTab;
    profileId: string;
    profileDefaultZoom: number;
  } | null {
    if (!sender || sender.isDestroyed()) return null;
    const context = windowContextRegistry.getContextForSender(sender);
    if (!context) return null;

    const tabs = getBrowserTabs();
    const senderTab = [...tabs.values()].find((tab) => tab.view?.webContents === sender);
    let activeTab = senderTab;
    if (!activeTab) {
      const windowId = getTabWindowIdForWebContents(sender);
      const activeTabId = windowId ? getActiveTabIdForWindow(windowId) : null;
      activeTab = activeTabId ? tabs.get(activeTabId) : undefined;
      if (!activeTab || activeTab.windowId !== windowId) return null;
    }
    if (!activeTab.view || activeTab.view.webContents.isDestroyed() ||
      activeTab.profileId !== context.id || activeTab.partition !== context.partition) return null;

    const profileId = context.id;
    const profileDefaultZoom = getProfileDefaultZoom(profileId);

    return {
      tab: activeTab,
      profileId,
      profileDefaultZoom,
    };
  }

  /**
   * Computes the current ZoomState for a given tab.
   */
  public getZoomState(tab: BrowserTab, profileId: string, profileDefaultZoom = 1.0): ZoomState {
    const webContents = tab.view.webContents;
    const currentFactor = !webContents.isDestroyed() ? (webContents.getZoomFactor ? webContents.getZoomFactor() : 1.0) : 1.0;
    const origin = extractCanonicalOrigin(tab.url) || tab.url || 'about:blank';
    const resolved = zoomStore.resolveEffectiveZoom(profileId, origin, profileDefaultZoom);

    return {
      tabId: tab.id,
      origin,
      zoomFactor: currentFactor,
      zoomPercent: Math.round(currentFactor * 100),
      isDefault: Math.abs(currentFactor - profileDefaultZoom) < 0.01,
      profileDefault: profileDefaultZoom,
      hasOverride: resolved.hasOverride,
    };
  }

  /**
   * Dispatches and executes a page tool command.
   */
  public async executeCommand<T = any>(
    commandId: PageToolCommandId,
    sender?: WebContents | null,
    payload?: any
  ): Promise<CommandResult<T>> {
    const ctx = this.resolveActiveContext(sender);
    if (!ctx) {
      return {
        status: 'error',
        error: 'Nenhuma aba ativa disponível para executar o comando.',
      };
    }

    const { tab, profileId, profileDefaultZoom } = ctx;
    const webContents = tab.view.webContents;
    const ownerWindow = getWindowRefForTab(tab.id);
    const requestPartition = windowContextRegistry.getContextForSender(sender!)?.partition;

    // Enforce agent control blocking for mutating commands
    const mutatingCommands: PageToolCommandId[] = [
      'zoom-in',
      'zoom-out',
      'zoom-reset',
      'set-zoom',
      'print',
      'print-to-pdf',
      'save-page',
    ];

    if (this.isAgentControlActive() && mutatingCommands.includes(commandId)) {
      return {
        status: 'error',
        error: 'Navegador bloqueado temporariamente pelo agente de IA.',
        tabId: tab.id,
      };
    }

    switch (commandId) {
      case 'find-in-page': {
        const options: FindInPageOptions = payload || { text: '' };
        const reqId = findSessionManager.startFind(tab.id, webContents, options);
        return {
          status: 'success',
          data: { requestId: reqId } as any,
          tabId: tab.id,
        };
      }

      case 'find-next': {
        const forward = payload?.forward !== false;
        const reqId = findSessionManager.findNext(tab.id, webContents, forward);
        return {
          status: 'success',
          data: { requestId: reqId } as any,
          tabId: tab.id,
        };
      }

      case 'find-previous': {
        const reqId = findSessionManager.findNext(tab.id, webContents, false);
        return {
          status: 'success',
          data: { requestId: reqId } as any,
          tabId: tab.id,
        };
      }

      case 'stop-find': {
        const action = payload?.action || 'clearSelection';
        findSessionManager.stopFind(tab.id, webContents, action);
        return {
          status: 'success',
          tabId: tab.id,
        };
      }

      case 'get-zoom': {
        const zoomState = this.getZoomState(tab, profileId, profileDefaultZoom);
        return {
          status: 'success',
          data: zoomState as any,
          tabId: tab.id,
        };
      }

      case 'zoom-in': {
        const currentState = this.getZoomState(tab, profileId, profileDefaultZoom);
        const nextZoom = getNextZoomLevel(currentState.zoomFactor, 'in');
        if (webContents.setZoomFactor) {
          webContents.setZoomFactor(nextZoom);
        }
        zoomStore.setOriginZoom(profileId, tab.url, nextZoom);
        const newState = this.getZoomState(tab, profileId, profileDefaultZoom);
        this.notifyZoomChanged(newState, tab.id);
        return {
          status: 'success',
          data: newState as any,
          tabId: tab.id,
        };
      }

      case 'zoom-out': {
        const currentState = this.getZoomState(tab, profileId, profileDefaultZoom);
        const nextZoom = getNextZoomLevel(currentState.zoomFactor, 'out');
        if (webContents.setZoomFactor) {
          webContents.setZoomFactor(nextZoom);
        }
        zoomStore.setOriginZoom(profileId, tab.url, nextZoom);
        const newState = this.getZoomState(tab, profileId, profileDefaultZoom);
        this.notifyZoomChanged(newState, tab.id);
        return {
          status: 'success',
          data: newState as any,
          tabId: tab.id,
        };
      }

      case 'zoom-reset': {
        zoomStore.removeOriginZoom(profileId, tab.url);
        if (webContents.setZoomFactor) {
          webContents.setZoomFactor(profileDefaultZoom);
        }
        const newState = this.getZoomState(tab, profileId, profileDefaultZoom);
        this.notifyZoomChanged(newState, tab.id);
        return {
          status: 'success',
          data: newState as any,
          tabId: tab.id,
        };
      }

      case 'set-zoom': {
        const zoomLevel = clampZoomLevel(payload?.zoomLevel ?? 1.0);
        if (webContents.setZoomFactor) {
          webContents.setZoomFactor(zoomLevel);
        }
        zoomStore.setOriginZoom(profileId, tab.url, zoomLevel);
        const newState = this.getZoomState(tab, profileId, profileDefaultZoom);
        this.notifyZoomChanged(newState, tab.id);
        return {
          status: 'success',
          data: newState as any,
          tabId: tab.id,
        };
      }

      case 'print': {
        const options: PrintOptions = payload || {};
        return new Promise<CommandResult<T>>((resolve) => {
          if (!webContents || webContents.isDestroyed() || !webContents.print) {
            resolve({
              status: 'error',
              error: 'Página não está disponível para impressão.',
              tabId: tab.id,
            });
            return;
          }

          try {
            webContents.print(
              {
                silent: !!options.silent,
                printBackground: options.printBackground !== false,
                deviceName: options.deviceName,
              },
              (success, failureReason) => {
                const current = this.isSameLiveTarget(sender!, tab, webContents, ownerWindow, profileId, requestPartition);
                if (!current) {
                  resolve({ status: 'error', error: 'Aba ou janela de origem foi fechada durante a impressão.', tabId: tab.id });
                  return;
                }
                if (success) {
                  resolve({ status: 'success', tabId: tab.id });
                } else if (failureReason === 'cancelled') {
                  resolve({ status: 'cancelled', tabId: tab.id });
                } else {
                  resolve({
                    status: 'error',
                    error: failureReason || 'Falha ao imprimir página.',
                    tabId: tab.id,
                  });
                }
              }
            );
          } catch (err: any) {
            resolve({
              status: 'error',
              error: err?.message || 'Erro inesperado na impressão.',
              tabId: tab.id,
            });
          }
        });
      }

      case 'print-to-pdf': {
        const options: PrintToPdfOptions = payload || {};
        if (!ownerWindow || ownerWindow.isDestroyed()) {
          return { status: 'error', error: 'Janela proprietária indisponível.', tabId: tab.id };
        }

        const { canceled, filePath } = await dialog.showSaveDialog(ownerWindow, {
          title: 'Salvar como PDF',
          defaultPath: `${tab.title || 'pagina'}.pdf`.replace(/[/\\?%*:|"<>]/g, '_'),
          filters: [{ name: 'Documentos PDF', extensions: ['pdf'] }],
        });

        if (canceled || !filePath) {
          return { status: 'cancelled', tabId: tab.id };
        }

        if (!this.isSameLiveTarget(sender!, tab, webContents, ownerWindow, profileId, requestPartition)) {
          return { status: 'error', error: 'Aba de origem foi fechada antes da captura.', tabId: tab.id };
        }

        let tempPath: string | undefined;
        try {
          const pdfBuffer = await webContents.printToPDF({
            landscape: !!options.landscape,
            displayHeaderFooter: !!options.displayHeaderFooter,
            printBackground: options.printBackground !== false,
          });

          if (!this.isSameLiveTarget(sender!, tab, webContents, ownerWindow, profileId, requestPartition)) {
            return { status: 'error', error: 'Aba ou janela de origem foi fechada durante a captura.', tabId: tab.id };
          }

          tempPath = `${filePath}.tmp.${Date.now()}`;
          await fs.promises.writeFile(tempPath, pdfBuffer);
          if (!this.isSameLiveTarget(sender!, tab, webContents, ownerWindow, profileId, requestPartition)) {
            await fs.promises.rm(tempPath, { force: true });
            return { status: 'error', error: 'Aba ou janela de origem foi fechada antes de salvar o PDF.', tabId: tab.id };
          }
          await fs.promises.rename(tempPath, filePath);

          return {
            status: 'success',
            data: { filePath } as any,
            tabId: tab.id,
          };
        } catch (err: any) {
          if (tempPath) await fs.promises.rm(tempPath, { force: true }).catch(() => undefined);
          return {
            status: 'error',
            error: `Falha ao gerar PDF: ${err?.message || 'Erro desconhecido'}`,
            tabId: tab.id,
          };
        }
      }

      case 'save-page': {
        const options: SavePageOptions = payload || {};
        if (!ownerWindow || ownerWindow.isDestroyed()) {
          return { status: 'error', error: 'Janela proprietária indisponível.', tabId: tab.id };
        }

        const { canceled, filePath } = await dialog.showSaveDialog(ownerWindow, {
          title: 'Salvar página como',
          defaultPath: `${tab.title || 'pagina'}.html`.replace(/[/\\?%*:|"<>]/g, '_'),
          filters: [
            { name: 'Página Web Completa (*.html)', extensions: ['html', 'htm'] },
            { name: 'Arquivo Único (*.mhtml)', extensions: ['mhtml'] },
          ],
        });

        if (canceled || !filePath) {
          return { status: 'cancelled', tabId: tab.id };
        }

        if (!this.isSameLiveTarget(sender!, tab, webContents, ownerWindow, profileId, requestPartition)) {
          return { status: 'error', error: 'Aba de origem foi fechada.', tabId: tab.id };
        }

        const saveType = filePath.endsWith('.mhtml')
          ? 'MHTML'
          : options.format === 'HTMLOnly'
          ? 'HTMLOnly'
          : 'HTMLComplete';

        try {
          await webContents.savePage(filePath, saveType);
          if (!this.isSameLiveTarget(sender!, tab, webContents, ownerWindow, profileId, requestPartition)) {
            return { status: 'error', error: 'Aba ou janela de origem foi fechada durante o salvamento.', tabId: tab.id };
          }
          return {
            status: 'success',
            data: { filePath, format: saveType } as any,
            tabId: tab.id,
          };
        } catch (err: any) {
          return {
            status: 'error',
            error: `Falha ao salvar página: ${err?.message || 'Erro de escrita'}`,
            tabId: tab.id,
          };
        }
      }

      case 'copy-url': {
        const currentUrl = tab.snapshot?.committedUrl || tab.snapshot?.displayUrl || tab.url;
        if (!currentUrl) {
          return { status: 'error', error: 'Nenhuma URL válida para copiar.', tabId: tab.id };
        }
        if (clipboard && typeof clipboard.writeText === 'function') {
          clipboard.writeText(currentUrl);
        }
        return {
          status: 'success',
          data: { url: currentUrl } as any,
          tabId: tab.id,
        };
      }

      case 'share-page': {
        const currentUrl = tab.snapshot?.committedUrl || tab.snapshot?.displayUrl || tab.url;
        const currentTitle = tab.title || 'Oyvyo Browser';
        const shareData: SharePayload = payload || { title: currentTitle, url: currentUrl };
        void shareData;

        // If native share is not supported by the environment, return error envelope
        return {
          status: 'error',
          error: 'O compartilhamento nativo não está disponível nesta plataforma.',
          tabId: tab.id,
        };
      }

      default:
        return {
          status: 'error',
          error: `Comando não reconhecido: ${commandId}`,
          tabId: tab.id,
        };
    }
  }

  /**
   * Applies the resolved effective zoom factor whenever a tab finishes navigation.
   */
  public applyEffectiveZoom(tab: BrowserTab, profileId: string): void {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;

    try {
      const profileDefaultZoom = getProfileDefaultZoom(profileId);
      const origin = extractCanonicalOrigin(tab.url);
      const resolved = zoomStore.resolveEffectiveZoom(profileId, origin, profileDefaultZoom);

      if (tab.view.webContents.setZoomFactor) {
        tab.view.webContents.setZoomFactor(resolved.zoomLevel);
      }
    } catch (err) {
      console.warn('[PageTools] Error applying effective zoom:', err);
    }
  }

  /**
   * Attaches find, zoom, context menu, and shortcut listeners to a BrowserTab's webContents.
   */
  public attachTabEventListeners(tab: BrowserTab, profileId: string): void {
    const webContents = tab.view?.webContents;
    if (!webContents || (typeof webContents.isDestroyed === 'function' && webContents.isDestroyed())) {
      return;
    }

    // 1. Found in page events
    webContents.on('found-in-page', (_event, result) => {
      const findResult = findSessionManager.handleFoundInPage(tab.id, result);
      if (findResult) {
        const ownerWindow = getWindowRefForTab(tab.id);
        if (ownerWindow && !ownerWindow.isDestroyed()) {
          ownerWindow.webContents.send('page-tools:find-result', findResult);
        }
      }
    });

    // 2. Context menu events
    webContents.on('context-menu', (_event, params) => {
      const ownerWindow = getWindowRefForTab(tab.id);
      if (!ownerWindow || ownerWindow.isDestroyed()) return;
      const menu = buildNativeContextMenu(ownerWindow, webContents, params);
      menu.popup({ window: ownerWindow, x: params.x, y: params.y });
    });

    // 3. Navigation lifecycle -> cleanup find and reapply effective zoom
    webContents.on('did-navigate', () => {
      findSessionManager.stopFind(tab.id, webContents, 'clearSelection');
      this.applyEffectiveZoom(tab, profileId);
    });
    webContents.on('did-navigate-in-page', () => {
      this.applyEffectiveZoom(tab, profileId);
    });

    // 4. Shortcut interception via before-input-event
    webContents.on('before-input-event', (event, input: Input) => {
      if (input.type !== 'keyDown') return;

      const isMac = process.platform === 'darwin';
      const cmdOrCtrl = isMac ? input.meta : input.control;
      const key = input.key.toLowerCase();

      // Ctrl/Cmd + F -> Open find in page
      if (cmdOrCtrl && !input.alt && key === 'f') {
        event.preventDefault();
        const ownerWindow = getWindowRefForTab(tab.id);
        if (ownerWindow && !ownerWindow.isDestroyed()) {
          ownerWindow.webContents.send('page-tools:open-find');
        }
        return;
      }

      // Ctrl/Cmd + Plus / Equals -> Zoom In
      if (cmdOrCtrl && !input.alt && (key === '+' || key === '=' || key === 'add')) {
        event.preventDefault();
        this.executeCommand('zoom-in', webContents);
        return;
      }

      // Ctrl/Cmd + Minus -> Zoom Out
      if (cmdOrCtrl && !input.alt && (key === '-' || key === 'subtract' || key === '_')) {
        event.preventDefault();
        this.executeCommand('zoom-out', webContents);
        return;
      }

      // Ctrl/Cmd + 0 -> Reset Zoom
      if (cmdOrCtrl && !input.alt && key === '0') {
        event.preventDefault();
        this.executeCommand('zoom-reset', webContents);
        return;
      }

      // Ctrl/Cmd + P -> Print
      if (cmdOrCtrl && !input.alt && key === 'p') {
        event.preventDefault();
        this.executeCommand('print', webContents);
        return;
      }

      // Ctrl/Cmd + S -> Save Page
      if (cmdOrCtrl && !input.alt && key === 's') {
        event.preventDefault();
        this.executeCommand('save-page', webContents);
        return;
      }

      // Escape -> Close find if active
      if (key === 'escape' && !cmdOrCtrl && !input.alt && !input.shift) {
        if (findSessionManager.getActiveFindTabId() === tab.id) {
          event.preventDefault();
          findSessionManager.stopFind(tab.id, webContents, 'clearSelection');
          const ownerWindow = getWindowRefForTab(tab.id);
          if (ownerWindow && !ownerWindow.isDestroyed()) {
            ownerWindow.webContents.send('page-tools:close-find');
          }
        }
      }
    });
  }

  public notifyZoomChanged(state: ZoomState, tabId: string): void {
    const ownerWindow = getWindowRefForTab(tabId);
    if (ownerWindow && !ownerWindow.isDestroyed()) {
      ownerWindow.webContents.send('page-tools:zoom-changed', state);
    }
  }
}

export const pageToolsDispatcher = new PageToolsDispatcher();

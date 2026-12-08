import type { PermissionManager } from '../agents/agent_permissions';

interface PermissionOwnerWindow {
  isDestroyed(): boolean;
  webContents: {
    id: number;
    isDestroyed(): boolean;
    send(channel: string, payload: unknown): void;
    once(event: 'destroyed', listener: () => void): unknown;
    removeListener(event: 'destroyed', listener: () => void): unknown;
  };
}

interface PendingOwner {
  window: PermissionOwnerWindow;
  tabId?: string;
  onDestroyed: () => void;
}

/** Routes agent-approval events to the window that owns the requesting tab. */
export class AgentPermissionRouter {
  private readonly owners = new Map<string, PendingOwner>();
  private getWindowForTab?: (tabId: string) => PermissionOwnerWindow | null;

  public attach(
    manager: PermissionManager,
    getWindowForTab: (tabId: string) => PermissionOwnerWindow | null,
    getFallbackWindow: () => PermissionOwnerWindow | null,
  ): void {
    this.getWindowForTab = getWindowForTab;
    manager.setRequestHandler((request) => {
      // A known tab must resolve to its own window. Never fall back to the main
      // window if that owner disappeared during an asynchronous action.
      const owner = request.tabId ? getWindowForTab(request.tabId) : getFallbackWindow();
      if (!owner || !this.isLive(owner)) {
        manager.settle(request.id, 'unavailable', 'A janela dona da ação não está mais disponível.');
        return;
      }

      const onDestroyed = () => manager.settle(request.id, 'unavailable', 'A janela dona da ação foi fechada.');
      this.owners.set(request.id, { window: owner, tabId: request.tabId, onDestroyed });
      owner.webContents.once('destroyed', onDestroyed);
      manager.awaitPresentation(request.id);
      owner.webContents.send('agent-permission-request', request);
    });

    manager.setSettledHandler((id, result) => {
      const pending = this.owners.get(id);
      if (!pending) return;
      this.owners.delete(id);
      pending.window.webContents.removeListener('destroyed', pending.onDestroyed);
      if (this.isLive(pending.window)) {
        pending.window.webContents.send('agent-permission-settled', { requestId: id, ...result });
      }
    });
  }

  public acknowledgePresentation(manager: PermissionManager, senderId: number, requestId: string): boolean {
    const pending = this.owners.get(requestId);
    if (!pending || !this.isLive(pending.window) || pending.window.webContents.id !== senderId) return false;
    if (pending.tabId && this.getWindowForTab?.(pending.tabId) !== pending.window) return false;
    return manager.acknowledgePresentation(requestId);
  }

  public resolve(
    manager: PermissionManager,
    senderWebContentsId: number,
    requestId: string,
    approved: boolean,
    reason?: string,
  ): boolean {
    const pending = this.owners.get(requestId);
    if (!pending || pending.window.webContents.id !== senderWebContentsId || !this.isLive(pending.window)) return false;
    if (pending.tabId && this.getWindowForTab?.(pending.tabId) !== pending.window) {
      manager.settle(requestId, 'invalidated', 'A aba da solicitação mudou de janela ou foi fechada.');
      return false;
    }
    return manager.resolve(requestId, approved, reason);
  }

  private isLive(window: PermissionOwnerWindow): boolean {
    return !window.isDestroyed() && !window.webContents.isDestroyed();
  }
}

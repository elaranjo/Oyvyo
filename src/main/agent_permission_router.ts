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
        manager.resolve(request.id, false, 'A janela dona da ação não está mais disponível.');
        return;
      }

      const onDestroyed = () => manager.resolve(request.id, false, 'A janela dona da ação foi fechada.');
      this.owners.set(request.id, { window: owner, tabId: request.tabId, onDestroyed });
      owner.webContents.once('destroyed', onDestroyed);
      owner.webContents.send('agent-permission-request', request);
    });

    manager.setSettledHandler((id, approved, reason) => {
      const pending = this.owners.get(id);
      if (!pending) return;
      this.owners.delete(id);
      pending.window.webContents.removeListener('destroyed', pending.onDestroyed);
      if (this.isLive(pending.window)) {
        pending.window.webContents.send('agent-permission-settled', { requestId: id, approved, reason });
      }
    });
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
      manager.resolve(requestId, false, 'A aba da solicitação mudou de janela ou foi fechada.');
      return false;
    }
    return manager.resolve(requestId, approved, reason);
  }

  private isLive(window: PermissionOwnerWindow): boolean {
    return !window.isDestroyed() && !window.webContents.isDestroyed();
  }
}

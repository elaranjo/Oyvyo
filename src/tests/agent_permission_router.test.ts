import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { AgentPermissionRouter } from '../main/agent_permission_router';

function makeWindow(id: number) {
  const webContents = new EventEmitter() as EventEmitter & { id: number; isDestroyed: () => boolean; send: (channel: string, payload: unknown) => void };
  const send = vi.fn();
  webContents.id = id;
  webContents.send = send;
  let destroyed = false;
  webContents.isDestroyed = () => destroyed;
  const window = {
    webContents,
    isDestroyed: () => destroyed,
    destroy: () => {
      destroyed = true;
      webContents.emit('destroyed');
    },
  };
  return { ...window, webContents: Object.assign(webContents, { sendMock: send }) };
}

function makeManager() {
  let onRequest: ((request: any) => void) | undefined;
  let onSettled: ((id: string, approved: boolean, reason?: string) => void) | undefined;
  const pending = new Set<string>();
  return {
    setRequestHandler: (handler: (request: any) => void) => { onRequest = handler; },
    setSettledHandler: (handler: (id: string, approved: boolean, reason?: string) => void) => { onSettled = handler; },
    issue: (request: any) => { pending.add(request.id); onRequest?.(request); },
    resolve: vi.fn((id: string, approved: boolean, reason?: string) => {
      if (!pending.delete(id)) return false;
      onSettled?.(id, approved, reason);
      return true;
    }),
  };
}

describe('AgentPermissionRouter', () => {
  it('routes prompts and settlements only to the window owning the tab', () => {
    const router = new AgentPermissionRouter();
    const manager = makeManager();
    const primary = makeWindow(10);
    const owner = makeWindow(20);
    router.attach(manager as any, (tabId) => tabId === 'tab-owner' ? owner : null, () => primary);

    manager.issue({ id: 'permission-1', tabId: 'tab-owner', currentUrl: 'https://example.test' });

    expect(owner.webContents.sendMock).toHaveBeenCalledWith('agent-permission-request', expect.objectContaining({ id: 'permission-1' }));
    expect(primary.webContents.sendMock).not.toHaveBeenCalled();
    expect(router.resolve(manager as any, primary.webContents.id, 'permission-1', true)).toBe(false);
    expect(router.resolve(manager as any, owner.webContents.id, 'permission-1', true)).toBe(true);
    expect(owner.webContents.sendMock).toHaveBeenLastCalledWith('agent-permission-settled', { requestId: 'permission-1', approved: true, reason: undefined });
    expect(primary.webContents.sendMock).not.toHaveBeenCalled();
  });

  it('denies a prompt when its tab owner is gone instead of falling back to the primary window', () => {
    const router = new AgentPermissionRouter();
    const manager = makeManager();
    const primary = makeWindow(10);
    router.attach(manager as any, () => null, () => primary);

    manager.issue({ id: 'permission-owner-gone', tabId: 'tab-gone' });

    expect(manager.resolve).toHaveBeenCalledWith('permission-owner-gone', false, 'A janela dona da ação não está mais disponível.');
    expect(primary.webContents.sendMock).not.toHaveBeenCalled();
  });

  it('rejects approval when the tab closed or changed owner while consent was pending', () => {
    const router = new AgentPermissionRouter();
    const manager = makeManager();
    const owner = makeWindow(20);
    let currentOwner: ReturnType<typeof makeWindow> | null = owner;
    router.attach(manager as any, () => currentOwner, () => null);
    manager.issue({ id: 'permission-stale-tab', tabId: 'tab-owner' });
    currentOwner = null;

    expect(router.resolve(manager as any, owner.webContents.id, 'permission-stale-tab', true)).toBe(false);
    expect(manager.resolve).toHaveBeenCalledWith('permission-stale-tab', false, 'A aba da solicitação mudou de janela ou foi fechada.');
  });

  it('cancels pending consent when the owning window closes', () => {
    const router = new AgentPermissionRouter();
    const manager = makeManager();
    const owner = makeWindow(20);
    router.attach(manager as any, () => owner, () => null);
    manager.issue({ id: 'permission-window-close', tabId: 'tab-owner' });

    owner.destroy();

    expect(manager.resolve).toHaveBeenCalledWith('permission-window-close', false, 'A janela dona da ação foi fechada.');
    expect(owner.webContents.sendMock).toHaveBeenCalledTimes(1);
  });
});

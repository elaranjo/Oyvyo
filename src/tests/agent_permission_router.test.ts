import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { PermissionManager } from '../agents/agent_permissions';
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
  const manager = new PermissionManager();
  const issued = (tabId: string) => manager.requestDecision({ type: 'clickId', data: { id: 1 } }, { tabId });
  return { manager, issued };
}

describe('AgentPermissionRouter', () => {
  it('routes prompts and settlements only to the window owning the tab', async () => {
    const router = new AgentPermissionRouter();
    const { manager, issued } = makeManager();
    const primary = makeWindow(10);
    const owner = makeWindow(20);
    router.attach(manager, (tabId) => tabId === 'tab-owner' ? owner : null, () => primary);

    const decision = issued('tab-owner');
    const id = owner.webContents.sendMock.mock.calls[0][1].id;

    expect(owner.webContents.sendMock).toHaveBeenCalledWith('agent-permission-request', expect.objectContaining({ id }));
    expect(primary.webContents.sendMock).not.toHaveBeenCalled();
    expect(router.resolve(manager, primary.webContents.id, id, true)).toBe(false);
    expect(router.acknowledgePresentation(manager, primary.webContents.id, id)).toBe(false);
    expect(router.resolve(manager, owner.webContents.id, id, true)).toBe(false);
    expect(router.acknowledgePresentation(manager, owner.webContents.id, id)).toBe(true);
    expect(router.resolve(manager, owner.webContents.id, id, true)).toBe(true);
    await expect(decision).resolves.toMatchObject({ outcome: 'approved' });
    expect(owner.webContents.sendMock).toHaveBeenLastCalledWith('agent-permission-settled', { requestId: id, approved: true, outcome: 'approved' });
    expect(primary.webContents.sendMock).not.toHaveBeenCalled();
  });

  it.each([true, false])('classifies timeout using the owner presentation receipt (%s)', async presented => {
    vi.useFakeTimers();
    try {
      const router = new AgentPermissionRouter();
      const manager = new PermissionManager({ timeoutMs: 100 });
      const owner = makeWindow(20);
      router.attach(manager, () => owner, () => null);
      const decision = manager.requestDecision({ type: 'clickId', data: { id: 1 } }, { tabId: 'tab' });
      const id = owner.webContents.sendMock.mock.calls[0][1].id;
      if (presented) expect(router.acknowledgePresentation(manager, 20, id)).toBe(true);
      await vi.advanceTimersByTimeAsync(100);
      await expect(decision).resolves.toMatchObject({ outcome: presented ? 'expired' : 'unavailable', approved: false });
      expect(router.resolve(manager, 20, id, true)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('denies a prompt when its tab owner is gone instead of falling back to the primary window', async () => {
    const router = new AgentPermissionRouter();
    const { manager, issued } = makeManager();
    const primary = makeWindow(10);
    router.attach(manager, () => null, () => primary);

    const decision = issued('tab-gone');

    await expect(decision).resolves.toMatchObject({ outcome: 'unavailable', approved: false });
    expect(primary.webContents.sendMock).not.toHaveBeenCalled();
  });

  it('rejects approval when the tab closed or changed owner while consent was pending', async () => {
    const router = new AgentPermissionRouter();
    const { manager, issued } = makeManager();
    const owner = makeWindow(20);
    let currentOwner: ReturnType<typeof makeWindow> | null = owner;
    router.attach(manager, () => currentOwner, () => null);
    const decision = issued('tab-owner');
    const id = owner.webContents.sendMock.mock.calls[0][1].id;
    currentOwner = null;

    expect(router.resolve(manager, owner.webContents.id, id, true)).toBe(false);
    await expect(decision).resolves.toMatchObject({ outcome: 'invalidated', approved: false });
  });

  it('cancels pending consent when the owning window closes', async () => {
    const router = new AgentPermissionRouter();
    const { manager, issued } = makeManager();
    const owner = makeWindow(20);
    router.attach(manager, () => owner, () => null);
    const decision = issued('tab-owner');

    owner.destroy();

    await expect(decision).resolves.toMatchObject({ outcome: 'unavailable', approved: false });
    expect(owner.webContents.sendMock).toHaveBeenCalledTimes(1);
  });
});

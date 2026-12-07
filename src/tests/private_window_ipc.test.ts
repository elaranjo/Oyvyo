import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { registerPrivateWindowIpcHandler } from '../security/private_window/private_window_ipc';

const handlers = new Map<string, (event: any) => unknown>();
vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (event: any) => unknown) => handlers.set(channel, handler)),
  },
}));

function registeredCaller() {
  const sender = new EventEmitter() as any;
  const frame = { isDestroyed: () => false, parent: null };
  sender.id = 9031;
  sender.mainFrame = frame;
  sender.isDestroyed = () => false;
  const win = { id: 9031, webContents: sender, isDestroyed: () => false } as any;
  const context = { id: 'profile-alpha', name: 'Alpha', partition: 'persist:alpha', status: 'active' } as any;
  windowContextRegistry.bindWindow(win, context);
  return { event: { sender, senderFrame: frame }, context, sender, frame };
}

describe('private window IPC', () => {
  afterEach(() => {
    handlers.clear();
    windowContextRegistry.clear();
  });

  it('opens with the profile context resolved from the registered sender', async () => {
    const caller = registeredCaller();
    const open = vi.fn(async () => true);
    registerPrivateWindowIpcHandler(open);
    await expect(handlers.get('private-window-open')!(caller.event)).resolves.toEqual({ success: true });
    expect(open).toHaveBeenCalledWith(caller.context);
  });

  it('rejects unregistered senders without invoking the window factory', async () => {
    const caller = registeredCaller();
    const open = vi.fn(async () => true);
    registerPrivateWindowIpcHandler(open);
    windowContextRegistry.clear();
    await expect(handlers.get('private-window-open')!(caller.event)).resolves.toEqual({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
    expect(open).not.toHaveBeenCalled();
  });

  it('rejects subframes and destroyed senders before invoking the window factory', async () => {
    const caller = registeredCaller();
    const open = vi.fn(async () => true);
    registerPrivateWindowIpcHandler(open);

    await expect(handlers.get('private-window-open')!({
      ...caller.event,
      senderFrame: { ...caller.frame, parent: caller.frame },
    })).resolves.toEqual({ success: false, error: 'UNAUTHORIZED_CONTEXT' });

    caller.sender.isDestroyed = () => true;
    await expect(handlers.get('private-window-open')!(caller.event))
      .resolves.toEqual({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
    expect(open).not.toHaveBeenCalled();
  });

  it('does not return a private-window result to a sender that closed during creation', async () => {
    const caller = registeredCaller();
    let complete!: (value: boolean) => void;
    const open = vi.fn(() => new Promise<boolean>((resolve) => { complete = resolve; }));
    registerPrivateWindowIpcHandler(open);
    const pending = handlers.get('private-window-open')!(caller.event);

    caller.sender.isDestroyed = () => true;
    complete(true);

    await expect(pending).resolves.toEqual({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
  });
});

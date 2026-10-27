import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { registerWindowIpcHandlers } from '../main/window_ipc';
import type { ProfileContext } from '../profiles/schemas';

const handlers = new Map<string, (event: any) => unknown>();
vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (event: any) => unknown) => handlers.set(channel, handler)),
  },
}));

function makeWindow(id: number) {
  const sender = new EventEmitter() as any;
  const frame = { isDestroyed: () => false, parent: null };
  sender.id = id;
  sender.mainFrame = frame;
  sender.isDestroyed = () => false;
  let maximized = false;
  const win = {
    id,
    webContents: sender,
    isDestroyed: () => false,
    minimize: vi.fn(),
    close: vi.fn(),
    isMaximized: () => maximized,
    maximize: vi.fn(() => { maximized = true; }),
    unmaximize: vi.fn(() => { maximized = false; }),
  } as any;
  const context = { id: `profile-${id}`, name: `Profile ${id}`, partition: `persist:${id}`, status: 'active' } as ProfileContext;
  windowContextRegistry.bindWindow(win, context);
  return { win, sender, frame };
}

describe('window IPC ownership', () => {
  afterEach(() => {
    handlers.clear();
    windowContextRegistry.clear();
  });

  it('minimizes, maximizes, reports, and closes only the sender owner window', async () => {
    registerWindowIpcHandlers();
    const a = makeWindow(901);
    const b = makeWindow(902);
    const eventB = { sender: b.sender, senderFrame: b.frame };

    await handlers.get('window-minimize')!(eventB);
    expect(b.win.minimize).toHaveBeenCalledOnce();
    expect(a.win.minimize).not.toHaveBeenCalled();

    await expect(handlers.get('window-maximize')!(eventB)).resolves.toEqual({ success: true, isMaximized: true });
    await expect(handlers.get('window-is-maximized')!(eventB)).resolves.toEqual({ isMaximized: true });
    expect(a.win.maximize).not.toHaveBeenCalled();

    await handlers.get('window-close')!(eventB);
    expect(b.win.close).toHaveBeenCalledOnce();
    expect(a.win.close).not.toHaveBeenCalled();
  });

  it('fails closed for an unregistered sender', async () => {
    registerWindowIpcHandlers();
    const orphan = makeWindow(903);
    windowContextRegistry.clear();

    await expect(handlers.get('window-close')!({ sender: orphan.sender, senderFrame: orphan.frame })).resolves.toEqual({ success: false });
  });

});

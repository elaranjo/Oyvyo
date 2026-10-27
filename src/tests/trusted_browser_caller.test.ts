import { afterEach, describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { isTrustedBrowserCallerCurrent, resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';
import { windowContextRegistry } from '../profiles/window_context_registry';
import type { ProfileContext } from '../profiles/schemas';

function createContext(id: string, partition: string): ProfileContext {
  return { id, name: id, partition, isDefault: false, status: 'active' } as ProfileContext;
}

function createSender(id: number) {
  const sender = new EventEmitter() as any;
  const frame = { isDestroyed: () => false, parent: null };
  sender.id = id;
  sender.mainFrame = frame;
  sender.isDestroyed = () => false;
  return { sender, frame };
}

describe('resolveTrustedBrowserCaller', () => {
  afterEach(() => windowContextRegistry.clear());

  it('resolves the owner and profile of a registered secondary window', () => {
    windowContextRegistry.clear();
    const { sender, frame } = createSender(620);
    const ownerWindow = { id: 620, webContents: sender, isDestroyed: () => false } as any;
    const context = createContext('profile-secondary', 'persist:profile-secondary');
    windowContextRegistry.bindWindow(ownerWindow, context);

    expect(resolveTrustedBrowserCaller({ sender, senderFrame: frame })).toEqual({ sender, frame, window: ownerWindow, context });
  });

  it('rejects subframes, destroyed senders, and unregistered WebContents', () => {
    windowContextRegistry.clear();
    const { sender, frame } = createSender(621);
    const ownerWindow = { id: 621, webContents: sender, isDestroyed: () => false } as any;
    windowContextRegistry.bindWindow(ownerWindow, createContext('profile-live', 'persist:profile-live'));

    expect(resolveTrustedBrowserCaller({ sender, senderFrame: { ...frame, parent: frame } as any })).toBeNull();
    sender.isDestroyed = () => true;
    expect(resolveTrustedBrowserCaller({ sender, senderFrame: frame })).toBeNull();
    sender.isDestroyed = () => false;
    expect(resolveTrustedBrowserCaller({ sender: createSender(622).sender, senderFrame: frame })).toBeNull();
  });

  it('revalidates sender, owner window, and profile context after an async boundary', () => {
    windowContextRegistry.clear();
    const { sender, frame } = createSender(623);
    const ownerWindow = { id: 623, webContents: sender, isDestroyed: () => false } as any;
    const context = createContext('profile-live', 'persist:profile-live');
    windowContextRegistry.bindWindow(ownerWindow, context);
    const event = { sender, senderFrame: frame };
    const authorized = resolveTrustedBrowserCaller(event)!;

    expect(isTrustedBrowserCallerCurrent(event, authorized)).toBe(true);
    windowContextRegistry.bindWindow(ownerWindow, createContext('profile-rebound', 'persist:profile-rebound'));
    expect(isTrustedBrowserCallerCurrent(event, authorized)).toBe(false);
    windowContextRegistry.clear();
    expect(isTrustedBrowserCallerCurrent(event, authorized)).toBe(false);
  });
});

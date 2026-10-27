import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from 'electron';
import type { ProfileContext } from '../profiles/schemas';
import { windowContextRegistry } from '../profiles/window_context_registry';

export interface TrustedBrowserCaller {
  sender: WebContents;
  frame: Electron.WebFrameMain;
  window: BrowserWindow;
  context: ProfileContext;
}

/**
 * Resolves renderer authority only for a live, registered browser-shell main
 * frame. Page WebContents, subframes, stale senders, and unowned windows fail
 * closed. Renderer payloads never participate in owner/profile selection.
 */
export function resolveTrustedBrowserCaller(event: IpcMainInvokeEvent | any): TrustedBrowserCaller | null {
  const sender = event?.sender as WebContents | undefined;
  const frame = event?.senderFrame as Electron.WebFrameMain | undefined;
  if (!sender || sender.isDestroyed() || !frame || frame.isDestroyed() || frame.parent || sender.mainFrame !== frame) {
    return null;
  }

  const window = windowContextRegistry.getWindowForSender(sender);
  const context = windowContextRegistry.getContextForSender(sender);
  if (!window || window.isDestroyed() || window.webContents !== sender || !context) return null;

  return { sender, frame, window, context };
}

/** Re-resolves a previously authorized sender after an asynchronous boundary. */
export function isTrustedBrowserCallerCurrent(
  event: IpcMainInvokeEvent | any,
  expected: TrustedBrowserCaller,
): boolean {
  const current = resolveTrustedBrowserCaller(event);
  return Boolean(current && current.sender === expected.sender && current.frame === expected.frame &&
    current.window === expected.window && current.context.id === expected.context.id &&
    current.context.partition === expected.context.partition);
}

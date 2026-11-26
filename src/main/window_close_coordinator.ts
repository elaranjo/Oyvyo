import type { BrowserWindow } from 'electron';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { claimTaskWindowCloseCoordinator, closeTabAndWait } from './tabs';

export interface WindowCloseState { handling: boolean; allowClose: boolean }
export interface WindowCloseHooks {
  capture: () => { tabIds: string[]; persist: () => Promise<void> };
  onRefused: () => Promise<void>;
  onError: (error: unknown) => void;
}
/** The normal close path preserves its pre-close session snapshot and native tab vetoes. */
export function attachNormalWindowCloseCoordinator(owner: BrowserWindow, hooks: WindowCloseHooks): WindowCloseState {
  const state: WindowCloseState = { handling: false, allowClose: false };
  owner.on('close', event => {
    if (state.allowClose || owner.isDestroyed()) return;
    event.preventDefault();
    if (state.handling) return;
    const task = claimTaskWindowCloseCoordinator(owner);
    windowContextRegistry.beginWindowClose(owner);
    state.handling = true;
    const refused = async () => {
      state.handling = false;
      windowContextRegistry.cancelWindowClose(owner);
      await hooks.onRefused();
    };
    void (async () => {
      try {
        const snapshot = hooks.capture();
        for (const tabId of snapshot.tabIds) {
          const closed = task ? await task.closeTab(tabId) : await closeTabAndWait(tabId, { includePinned: true, applyLastTabPolicy: false });
          if (!closed) { await refused(); return; }
        }
        if (task && !task.canCommit()) { await refused(); return; }
        await snapshot.persist();
        // Saving may await disk I/O while cancellation, a new tab, or policy/profile change occurs.
        if (task && !task.canCommit()) { await refused(); return; }
        state.allowClose = true;
        state.handling = false;
        owner.close();
      } catch (error) {
        state.handling = false;
        windowContextRegistry.cancelWindowClose(owner);
        hooks.onError(error);
      } finally { task?.finish(state.allowClose); }
    })();
  });
  return state;
}

import { profileIpcManager } from '../profiles/profile_ipc';
import type { SessionCoordinator } from './session_coordinator';
import type { ClosedTabRecord, SessionSnapshot } from './types';

export interface RegisterSessionIpcOptions {
  sessionCoordinator: SessionCoordinator;
}

export function registerSessionIpc(options: RegisterSessionIpcOptions): void {
  const { sessionCoordinator } = options;

  // 1. Get crash / recoverable state
  profileIpcManager.registerProfileScopedHandler<
    void,
    { success: boolean; hasCrash: boolean; snapshot: SessionSnapshot | null }
  >(
    'session-get-recoverable',
    async (context) => {
      const store = await sessionCoordinator.getStoreForProfile(context);
      const hasCrash = store.wasUncleanShutdown();
      const snapshot = store.getRecoverableSnapshot();
      return { success: true, hasCrash, snapshot };
    },
    'Checks if there is an unrecovered crash session snapshot for sender profile'
  );

  // 2. Restore crash snapshot
  profileIpcManager.registerProfileScopedHandler<
    void,
    { success: boolean; restoredCount: number; error?: string }
  >(
    'session-restore-crash',
    async (context, _payload, _event, isCallerCurrent) => {
      const store = await sessionCoordinator.getStoreForProfile(context);
      if (!isCallerCurrent()) return { success: false, restoredCount: 0, error: 'UNAUTHORIZED_CONTEXT' };
      if (!store.wasUncleanShutdown()) return { success: false, restoredCount: 0 };
      const res = await sessionCoordinator.restoreSession(context, isCallerCurrent);
      if (!isCallerCurrent()) return { success: false, restoredCount: res.restoredCount, error: 'UNAUTHORIZED_CONTEXT' };
      if (res.success) store.clearCrashState();
      return { success: res.success, restoredCount: res.restoredCount, error: res.error };
    },
    'Restores tabs from an unclean shutdown session snapshot'
  );

  // 3. Discard crash snapshot
  profileIpcManager.registerProfileScopedHandler<
    void,
    { success: boolean }
  >(
    'session-discard-crash',
    async (context) => {
      const store = await sessionCoordinator.getStoreForProfile(context);
      if (store.wasUncleanShutdown()) await store.discardCrashSnapshot();
      return { success: true };
    },
    'Discards crash session snapshot and continues with clean session'
  );

  // 4. Get recently closed tabs
  profileIpcManager.registerProfileScopedHandler<
    void,
    { success: boolean; tabs: ClosedTabRecord[] }
  >(
    'session-get-recently-closed',
    async (context) => {
      const tabs = await sessionCoordinator.getRecentlyClosedTabs(context);
      return { success: true, tabs };
    },
    'Returns recently closed tabs for the sender profile'
  );

  // 5. Reopen recently closed tab
  profileIpcManager.registerProfileScopedHandler<
    void,
    { success: boolean; tab: ClosedTabRecord | null }
  >(
    'session-reopen-closed-tab',
    async (context) => {
      const tab = await sessionCoordinator.reopenClosedTab(context);
      return { success: !!tab, tab };
    },
    'Reopens the most recently closed tab in the sender profile'
  );

  profileIpcManager.registerProfileScopedHandler<void, { success: boolean; windows: any[] }>(
    'session-get-recently-closed-windows',
    async (context) => ({ success: true, windows: await sessionCoordinator.getRecentlyClosedWindows(context) }),
    'Returns recently closed windows for the sender profile'
  );

  profileIpcManager.registerProfileScopedHandler<void, { success: boolean; window: any | null }>(
    'session-reopen-closed-window',
    async (context) => {
      const window = await sessionCoordinator.reopenRecentlyClosedWindow(context);
      return { success: Boolean(window), window };
    },
    'Reopens the most recently closed window in the sender profile'
  );
}

import type { ProfileContext } from './schemas';
import type { BrowserDefaultSettings, StartupMode } from './settings_schemas';

export interface NewTabProvider {
  openNewTab(context: ProfileContext, url?: string, targetWindowId?: string, activate?: boolean): Promise<void> | void;
}

export interface SessionRestoreResult {
  success: boolean;
  restoredCount: number;
  error?: string;
}

export interface SessionRestoreProvider {
  restorePinnedTabs?(context: ProfileContext, isCallerCurrent: () => boolean, primaryWindowId?: string): Promise<SessionRestoreResult>;
  restoreSession(context: ProfileContext, isCallerCurrent?: () => boolean, primaryWindowId?: string): Promise<SessionRestoreResult> | SessionRestoreResult;
}

export type StartupResolvedAction = 'new-tab' | 'home-pages' | 'restore' | 'restore-fallback-new-tab';

export interface StartupDispatchResult {
  mode: StartupMode;
  resolvedAction: StartupResolvedAction;
  urlsOpened: string[];
  restoredCount?: number;
  fallbackReason?: string;
}

/**
 * Coordinates browser startup dispatch based on canonical settings.
 * Operates purely via optional consumer interfaces without importing downstream
 * omnibox, history, session-recovery, or download implementations.
 */
export class StartupCoordinator {
  private newTabProvider: NewTabProvider | null = null;
  private sessionRestoreProvider: SessionRestoreProvider | null = null;

  public registerNewTabProvider(provider: NewTabProvider | null): void {
    this.newTabProvider = provider;
  }

  public registerSessionRestoreProvider(provider: SessionRestoreProvider | null): void {
    this.sessionRestoreProvider = provider;
  }

  public hasNewTabProvider(): boolean {
    return this.newTabProvider !== null;
  }

  public hasSessionRestoreProvider(): boolean {
    return this.sessionRestoreProvider !== null;
  }

  /**
   * Deterministically dispatches startup for the given profile and settings.
   */
  public async dispatchStartup(
    context: ProfileContext,
    settings: BrowserDefaultSettings,
    primaryWindowId?: string,
    isCallerCurrent: () => boolean = () => true,
  ): Promise<StartupDispatchResult> {
    const startupConfig = settings.startup;

    const openTab = async (url?: string, activate = true) => {
      if (isCallerCurrent()) await this.newTabProvider?.openNewTab(context, url, primaryWindowId, activate);
    };
    if (startupConfig.mode !== 'restore' && !context.partition.startsWith('private:')) {
      await this.sessionRestoreProvider?.restorePinnedTabs?.(context, isCallerCurrent, primaryWindowId);
    }

    switch (startupConfig.mode) {
      case 'home-pages': {
        const pages = startupConfig.homePages.length > 0 ? startupConfig.homePages : ['about:blank'];
        for (const [index, pageUrl] of pages.entries()) await openTab(pageUrl, index === 0);
        return {
          mode: 'home-pages',
          resolvedAction: 'home-pages',
          urlsOpened: pages,
        };
      }

      case 'restore': {
        if (!this.sessionRestoreProvider) {
          // Explicit fallback to new tab
          await openTab();
          return {
            mode: 'restore',
            resolvedAction: 'restore-fallback-new-tab',
            urlsOpened: ['about:blank'],
            fallbackReason: 'Session restore provider not registered.',
          };
        }

        try {
          const restoreResult = await this.sessionRestoreProvider.restoreSession(context, isCallerCurrent, primaryWindowId);
          if (restoreResult.success && restoreResult.restoredCount > 0) {
            return {
              mode: 'restore',
              resolvedAction: 'restore',
              urlsOpened: [],
              restoredCount: restoreResult.restoredCount,
            };
          }

          // Fallback to new tab if restore returned 0 tabs or failed
          await openTab();
          return {
            mode: 'restore',
            resolvedAction: 'restore-fallback-new-tab',
            urlsOpened: ['about:blank'],
            fallbackReason:
              restoreResult.error ||
              (restoreResult.restoredCount === 0 ? 'No previous session tabs found.' : 'Session restore failed.'),
          };
        } catch (error: any) {
          // Catch any unexpected exception in restore provider and fallback safely
          await openTab();
          return {
            mode: 'restore',
            resolvedAction: 'restore-fallback-new-tab',
            urlsOpened: ['about:blank'],
            fallbackReason: `Session restore exception: ${error?.message || error}`,
          };
        }
      }

      case 'new-tab':
      default: {
        await openTab();
        return {
          mode: 'new-tab',
          resolvedAction: 'new-tab',
          urlsOpened: ['about:blank'],
        };
      }
    }
  }
}

export const startupCoordinator = new StartupCoordinator();

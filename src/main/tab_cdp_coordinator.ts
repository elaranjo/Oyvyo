export interface TabCdpTarget {
  tabId: string;
  webContents?: any;
  url?: string;
  title?: string;
  targetId?: string;
}

export interface TabCdpAdapter {
  attachToTab: (tabId: string, hint?: TabCdpTarget) => Promise<unknown>;
  detachFromTab?: (tabId: string) => Promise<void>;
  getCurrentTabId?: () => string | undefined;
}

export interface TabCdpResult {
  success: boolean;
  tabId: string;
  generation: number;
  error?: string;
}

/**
 * Serializes retargeting so a close/move cannot race an activation and attach
 * the agent to a replacement tab that happens to reuse the old position.
 */
export class TabCdpCoordinator {
  private operation: Promise<unknown> = Promise.resolve();
  private generation = 0;
  private pinnedTabId?: string;
  private pendingRetarget?: TabCdpTarget;

  public getGeneration(): number {
    return this.generation;
  }

  public whenIdle(): Promise<void> {
    return this.operation.then(() => undefined, () => undefined);
  }

  /** Keep the task's CDP target stable while the user browses elsewhere. */
  public pin(tabId: string): boolean {
    if (this.pinnedTabId && this.pinnedTabId !== tabId) return false;
    this.pinnedTabId = tabId;
    this.pendingRetarget = undefined;
    return true;
  }

  /** Release a task target and attach the most recently selected tab, if any. */
  public release(adapter: TabCdpAdapter | undefined, tabId: string): Promise<TabCdpResult | undefined> {
    if (this.pinnedTabId !== tabId) return Promise.resolve(undefined);
    this.pinnedTabId = undefined;
    const pending = this.pendingRetarget;
    this.pendingRetarget = undefined;
    return pending ? this.retarget(adapter, pending) : Promise.resolve(undefined);
  }

  /** Follow an explicit task-owned tab transition without releasing task ownership. */
  public async transfer(adapter: TabCdpAdapter | undefined, fromTabId: string, target: TabCdpTarget): Promise<boolean> {
    if (this.pinnedTabId !== fromTabId) return false;
    this.pinnedTabId = target.tabId;
    this.pendingRetarget = undefined;
    const result = await this.retarget(adapter, target);
    if (!result.success && this.pinnedTabId === target.tabId) this.pinnedTabId = fromTabId;
    return result.success;
  }

  public retarget(adapter: TabCdpAdapter | undefined, target: TabCdpTarget): Promise<TabCdpResult> {
    if (this.pinnedTabId && target.tabId !== this.pinnedTabId) {
      this.pendingRetarget = target;
      return Promise.resolve({ success: true, tabId: this.pinnedTabId, generation: this.generation });
    }
    if (this.pinnedTabId === target.tabId) {
      // Selecting the task tab again supersedes a tab selected earlier while
      // the task was pinned. If the task ends now, there is nothing to restore.
      this.pendingRetarget = undefined;
    }
    if (this.pinnedTabId === target.tabId && adapter?.getCurrentTabId?.() === target.tabId) {
      return Promise.resolve({ success: true, tabId: target.tabId, generation: this.generation });
    }
    const run = async (): Promise<TabCdpResult> => {
      const generation = ++this.generation;
      if (!adapter?.attachToTab) {
        return { success: true, tabId: target.tabId, generation };
      }
      try {
        const previousTabId = adapter.getCurrentTabId?.();
        if (previousTabId && previousTabId !== target.tabId && adapter.detachFromTab) {
          await adapter.detachFromTab(previousTabId);
        }
        const attached = await adapter.attachToTab(target.tabId, target);
        if (generation !== this.generation) {
          // A close can invalidate this retarget while the debugger attach is
          // in flight. Release that exact target when the stale attach settles
          // so it cannot keep an orphaned WebContents alive.
          if (adapter.detachFromTab) await adapter.detachFromTab(target.tabId);
          return { success: false, tabId: target.tabId, generation, error: 'STALE_RETARGET' };
        }
        if (!attached) {
          return { success: false, tabId: target.tabId, generation, error: 'CDP_ATTACH_FAILED' };
        }
        return { success: true, tabId: target.tabId, generation };
      } catch (error) {
        return { success: false, tabId: target.tabId, generation, error: error instanceof Error ? error.message : String(error) };
      }
    };
    const next = this.operation.then(run, run);
    this.operation = next.then(() => undefined, () => undefined);
    return next;
  }

  public detach(adapter: TabCdpAdapter | undefined, tabId: string): Promise<void> {
    if (this.pinnedTabId && tabId !== this.pinnedTabId) {
      if (this.pendingRetarget?.tabId === tabId) this.pendingRetarget = undefined;
      return Promise.resolve();
    }
    if (this.pinnedTabId === tabId) {
      this.pinnedTabId = undefined;
      this.pendingRetarget = undefined;
    }
    if (this.pendingRetarget?.tabId === tabId) this.pendingRetarget = undefined;
    this.generation += 1;
    // Detachment is the safety action when a tab is closing. Do not queue it
    // behind a CDP retarget that may itself be waiting on the closing renderer.
    const next = Promise.resolve().then(async () => {
      if (adapter?.detachFromTab) await adapter.detachFromTab(tabId);
    });
    this.operation = next.then(() => undefined, () => undefined);
    return next;
  }
}

export default TabCdpCoordinator;

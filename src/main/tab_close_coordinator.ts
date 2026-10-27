export interface BatchClosePlan {
  attempted: string[];
  cancelled: string[];
}

/**
 * Process-independent state machine for page `beforeunload` decisions.  It is
 * deliberately small so batch-close behavior can be tested without Electron
 * while the tabs adapter remains responsible for the actual WebContentsView.
 */
export class BeforeUnloadCoordinator {
  private readonly pending = new Set<string>();

  public markPending(tabId: string): void {
    if (tabId.trim()) this.pending.add(tabId);
  }

  public clear(tabId: string): void {
    this.pending.delete(tabId);
  }

  public isPending(tabId: string): boolean {
    return this.pending.has(tabId);
  }

  public planBatch(tabIds: string[], confirmBeforeUnload = false): BatchClosePlan {
    const attempted: string[] = [];
    const cancelled: string[] = [];
    for (const tabId of [...new Set(tabIds)]) {
      if (this.pending.has(tabId) && !confirmBeforeUnload) {
        cancelled.push(tabId);
        break;
      }
      attempted.push(tabId);
    }
    return { attempted, cancelled };
  }
}

export default BeforeUnloadCoordinator;

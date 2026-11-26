/** A main-process capability owned by the task's existing cleanup lease. */
export interface AgentTaskShutdownLease {
  (): void;
  protectTerminal: (timeoutMs: number) => { readonly signal: AbortSignal; release: () => void } | undefined;
  interrupt: () => void;
}
export interface AgentTaskOwner { profileId: string; partition: string; windowId?: string }
export interface AgentDrainScope { profileId: string; partition?: string; windowId?: string }
interface DrainEntry {
  owner?: AgentTaskOwner;
  cancel: () => void;
  settled: Promise<void>;
  done: boolean;
  cancelled: boolean;
  protection?: { controller: AbortController; deadline: number; timer: ReturnType<typeof setTimeout> };
}
/** Keeps task cleanup ahead of model/sidecar teardown. Contains no task payloads. */
export class AgentShutdownBarrier {
  private entries = new Set<DrainEntry>();
  private draining = false;
  private scopeDrains = new Map<string, { scope: AgentDrainScope; settled: Promise<void> }>();

  private matches(owner: AgentTaskOwner | undefined, scope: AgentDrainScope): boolean {
    return !!owner && owner.profileId === scope.profileId && (scope.partition === undefined || owner.partition === scope.partition) && (scope.windowId === undefined || owner.windowId === scope.windowId);
  }
  private entryDraining(entry: DrainEntry): boolean {
    return this.draining || [...this.scopeDrains.values()].some(drain => this.matches(entry.owner, drain.scope));
  }
  private validScope(scope: AgentDrainScope): boolean {
    return !!scope && typeof scope.profileId === 'string' && scope.profileId.length > 0 && scope.profileId.length <= 128 &&
      (scope.partition === undefined || typeof scope.partition === 'string' && scope.partition.length > 0 && scope.partition.length <= 256) && (scope.windowId === undefined || typeof scope.windowId === 'string' && scope.windowId.length > 0 && scope.windowId.length <= 128);
  }

  get isDraining(): boolean { return this.draining; }

  private interrupt(entry: DrainEntry): void {
    if (entry.done || entry.cancelled) return;
    entry.cancelled = true;
    if (entry.protection) { clearTimeout(entry.protection.timer); entry.protection.controller.abort(); }
    // One callback failure must not leave another task running or escape a timer.
    try { entry.cancel(); } catch { /* Cleanup must still settle or the drain fails. */ }
  }

  track(cancel: () => void, owner?: AgentTaskOwner): AgentTaskShutdownLease | undefined {
    if (this.draining || owner && (!this.validScope(owner) || typeof owner.partition !== 'string') ||
        this.scopeDrains.size > 0 && (!owner || [...this.scopeDrains.values()].some(drain => this.matches(owner, drain.scope)))) return undefined;
    const owned = owner ? { profileId: owner.profileId, partition: owner.partition, ...(owner.windowId === undefined ? {} : { windowId: owner.windowId }) } : undefined;
    let resolve!: () => void;
    const entry: DrainEntry = { owner: owned, cancel, settled: new Promise<void>(done => { resolve = done; }), done: false, cancelled: false };
    this.entries.add(entry);
    const finish = (() => {
      if (entry.done) return;
      entry.done = true;
      if (entry.protection) { clearTimeout(entry.protection.timer); entry.protection.controller.abort(); }
      this.entries.delete(entry); resolve();
    }) as AgentTaskShutdownLease;
    finish.interrupt = () => this.interrupt(entry);
    finish.protectTerminal = timeoutMs => {
      if (this.entryDraining(entry) || entry.done || entry.cancelled || entry.protection || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30000) return undefined;
      const controller = new AbortController();
      const protection = { controller, deadline: performance.now() + timeoutMs, timer: setTimeout(() => this.interrupt(entry), timeoutMs) };
      entry.protection = protection;
      return { signal: controller.signal, release: () => {
        if (entry.protection !== protection) return;
        clearTimeout(protection.timer); protection.controller.abort(); entry.protection = undefined;
        if (this.entryDraining(entry) && !entry.done) this.interrupt(entry);
      } };
    };
    return finish;
  }

  private async waitForEntries(pending: DrainEntry[], timeoutMs: number, message: string, extra: Promise<void>[] = []): Promise<void> {
    let protectedRemaining = 0;
    for (const entry of pending) {
      const protection = entry.protection;
      if (protection && !protection.controller.signal.aborted && protection.deadline > performance.now()) {
        protectedRemaining = Math.max(protectedRemaining, Math.min(30000, Math.ceil(protection.deadline - performance.now())));
      } else this.interrupt(entry);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all([...pending.map(entry => entry.settled), ...extra]),
        new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs + protectedRemaining); }),
      ]);
    } finally { if (timer) clearTimeout(timer); }
  }

  /** Teardown of one private partition or a whole profile waits for its host
   * callbacks/PrivateInputs cleanup, without cancelling unrelated owners. */
  async runAfterScopeDrain<T>(scope: AgentDrainScope, teardown: () => Promise<T>, timeoutMs = 5000): Promise<T> {
    if (!this.validScope(scope) || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30000) throw new Error('Invalid scoped agent drain');
    if (this.draining) throw new Error('Global agent shutdown drain already active');
    const owned = { profileId: scope.profileId, ...(scope.partition === undefined ? {} : { partition: scope.partition }), ...(scope.windowId === undefined ? {} : { windowId: scope.windowId }) };
    if ([...this.scopeDrains.values()].some(drain => drain.scope.profileId === owned.profileId &&
        (drain.scope.partition === undefined || owned.partition === undefined || drain.scope.partition === owned.partition) &&
        (drain.scope.windowId === undefined || owned.windowId === undefined || drain.scope.windowId === owned.windowId))) throw new Error('Scoped agent drain already active');
    if (this.scopeDrains.size >= 32) throw new Error('Scoped agent drain capacity reached');
    const key = JSON.stringify([owned.profileId, owned.partition ?? null, owned.windowId ?? null]);
    let resolve!: () => void;
    const record = { scope: owned, settled: new Promise<void>(done => { resolve = done; }) };
    this.scopeDrains.set(key, record);
    try {
      await this.waitForEntries([...this.entries].filter(entry => this.matches(entry.owner, owned)), timeoutMs, 'Scoped agent drain timed out');
      return await teardown();
    } finally { this.scopeDrains.delete(key); resolve(); }
  }

  async runAfterDrain<T>(teardown: () => Promise<T>, timeoutMs = 5000): Promise<T> {
    if (this.draining) throw new Error('Agent shutdown drain already active');
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 30000) throw new Error('Invalid agent shutdown deadline');
    this.draining = true;
    try {
      // Existing scoped cleanup still needs the sidecar/journal. Keep global
      // resource teardown behind its ACK, not merely behind task cleanup.
      await this.waitForEntries([...this.entries], timeoutMs, 'Agent shutdown drain timed out', [...this.scopeDrains.values()].map(drain => drain.settled));
      return await teardown();
    } finally { this.draining = false; }
  }
}

export const agentShutdownBarrier = new AgentShutdownBarrier();

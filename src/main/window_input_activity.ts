/** Bounded, ephemeral native holds shared by a window's chrome and page views.
 * No key identity leaves this collector. This can revoke work, never authorize it. */
export class WindowInputActivity {
  private readonly keys = new Map<string, number>();
  private readonly buttons = new Map<string, number>();
  // null means overflow from multiple sources; only a window reset can clear it.
  private overflow: number | null | undefined;
  private lastTick?: number;
  private lastAt?: number;
  private readonly lastAtBySource = new Map<number, { tick: number; epoch: number }>();

  constructor(private readonly now = () => performance.now(), private readonly epoch = () => Date.now()) {}

  private touch(source?: number): void {
    this.lastTick = this.now(); this.lastAt = this.epoch();
    if (source !== undefined) this.lastAtBySource.set(source, { tick: this.lastTick, epoch: this.lastAt });
  }

  key(source: number, input: { type: string; code?: string; key?: string }): 'activity' | 'release' | 'none' {
    const key = input.code || input.key;
    if (input.type === 'keyDown') {
      if (typeof key === 'string' && key.length > 0 && key.length <= 64 && (this.keys.size < 64 || this.keys.has(key))) {
        if (!this.keys.has(key)) this.keys.set(key, source);
      } else this.overflow = this.overflow === undefined || this.overflow === source ? source : null;
      this.touch(source); return 'activity';
    }
    if (input.type === 'keyUp' && key && this.keys.has(key)) {
      const owner = this.keys.get(key)!; this.keys.delete(key); this.touch(source); this.touch(owner); return 'release';
    }
    return 'none';
  }

  mouse(source: number, input: { type: string; button?: string }): 'activity' | 'release' | 'none' {
    const button = ['left', 'right', 'middle'].includes(input.button ?? '') ? input.button! : undefined;
    if (input.type === 'mouseUp' && button && this.buttons.has(button)) {
      const owner = this.buttons.get(button)!; this.buttons.delete(button); this.touch(source); this.touch(owner); return 'release';
    }
    if (input.type === 'mouseDown' || input.type === 'mouseWheel' || input.type === 'contextMenu' ||
        (input.type === 'mouseMove' && this.buttons.size > 0)) {
      if (input.type === 'mouseDown' && button && !this.buttons.has(button)) this.buttons.set(button, source);
      this.touch(source); return 'activity';
    }
    return 'none';
  }

  /** A renderer retiring cannot clear a different renderer's held input. */
  retire(source: number): boolean {
    let changed = false;
    for (const [key, owner] of this.keys) if (owner === source) { this.keys.delete(key); changed = true; }
    for (const [button, owner] of this.buttons) if (owner === source) { this.buttons.delete(button); changed = true; }
    if (this.overflow === source) { this.overflow = undefined; changed = true; }
    if (changed) { this.lastAtBySource.delete(source); this.touch(); }
    return changed;
  }

  /** Window blur loses knowledge of releases elsewhere in the OS. */
  reset(): boolean {
    const changed = this.isInteracting;
    this.keys.clear(); this.buttons.clear(); this.overflow = undefined;
    this.lastAtBySource.clear();
    if (changed) this.touch();
    return changed;
  }

  get isInteracting(): boolean { return this.keys.size > 0 || this.buttons.size > 0 || this.overflow !== undefined; }
  ownsInput(source: number): boolean {
    return [...this.keys.values(), ...this.buttons.values()].includes(source) || this.overflow === source || this.overflow === null;
  }
  snapshot(excludeHeldSource?: number): { isInteracting: boolean; lastAt?: number; idleForMs?: number } {
    const heldOutsideExcludedSource = excludeHeldSource === undefined
      ? this.isInteracting
      : [...this.keys.values(), ...this.buttons.values()].some(source => source !== excludeHeldSource) ||
        (this.overflow !== undefined && this.overflow !== excludeHeldSource);
    return { isInteracting: heldOutsideExcludedSource, ...(this.lastTick === undefined ? {} : {
      lastAt: this.lastAt, idleForMs: Math.max(0, this.now() - this.lastTick),
    }) };
  }

  snapshotFor(source: number): { isInteracting: boolean; lastAt?: number; idleForMs?: number } {
    const held = [...this.keys.values(), ...this.buttons.values()].some(owner => owner === source) ||
      this.overflow === source || this.overflow === null;
    const activity = this.lastAtBySource.get(source);
    return { isInteracting: held, ...(activity ? { lastAt: activity.epoch, idleForMs: Math.max(0, this.now() - activity.tick) } : {}) };
  }
}

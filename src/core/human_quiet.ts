/** Ephemeral host activity metadata. idleForMs is measured on the collector's
 * monotonic clock; lastAt remains a wall timestamp for compatibility/records. */
export interface HumanActivitySnapshot {
  sequence: number;
  lastAt: number;
  origin: 'human' | 'unknown';
  isInteracting?: boolean;
  idleForMs?: number;
}
export const HUMAN_QUIET_WINDOW_MS = 800;

export function needsHumanQuiet(activity: HumanActivitySnapshot): boolean {
  if (activity.isInteracting) return true;
  if (activity.idleForMs !== undefined) {
    return !Number.isFinite(activity.idleForMs) || activity.idleForMs < HUMAN_QUIET_WINDOW_MS;
  }
  // A positive/negative legacy wall timestamp identifies activity, not elapsed
  // time. Zero is the existing caller sentinel for no recent timed activity.
  return activity.lastAt !== 0;
}

/** Observe release/activity transitions without subtracting wall timestamps.
 * Legacy callers get a conservative full window after the latest observation;
 * the native collector's monotonic duration avoids that extra polling delay. */
export class HumanQuietWindow {
  private changedAt: number;
  private previous: Pick<HumanActivitySnapshot, 'sequence' | 'lastAt' | 'isInteracting'>;
  private observedHold: boolean;
  constructor(initial: HumanActivitySnapshot, private readonly now: () => number = () => performance.now()) {
    this.changedAt = now();
    this.previous = { sequence: initial.sequence, lastAt: initial.lastAt, isInteracting: initial.isInteracting };
    this.observedHold = Boolean(initial.isInteracting);
  }
  isQuiet(activity: HumanActivitySnapshot): boolean {
    const now = this.now();
    if (activity.sequence !== this.previous.sequence || activity.lastAt !== this.previous.lastAt ||
        Boolean(activity.isInteracting) !== Boolean(this.previous.isInteracting) || now < this.changedAt) {
      this.changedAt = now;
      this.previous = { sequence: activity.sequence, lastAt: activity.lastAt, isInteracting: activity.isInteracting };
    }
    if (activity.isInteracting) { this.observedHold = true; return false; }
    if (activity.idleForMs !== undefined) {
      return Number.isFinite(activity.idleForMs) && activity.idleForMs >= HUMAN_QUIET_WINDOW_MS;
    }
    if (!Number.isFinite(activity.lastAt)) return false;
    if (activity.lastAt === 0 && !this.observedHold) return true;
    return now - this.changedAt >= HUMAN_QUIET_WINDOW_MS;
  }
}

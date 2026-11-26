import { describe, it, expect } from 'vitest';
import { HumanQuietWindow, needsHumanQuiet, type HumanActivitySnapshot } from '../core/human_quiet';
const activity = (extra: Partial<HumanActivitySnapshot> = {}): HumanActivitySnapshot => ({ sequence: 1, lastAt: 5000, origin: 'unknown', ...extra });
describe('monotonic human quiet window', () => {
  it('uses collector idle duration when the recorded wall time is in the future', () => {
    const initial = activity({ lastAt: Date.now() + 60_000, idleForMs: 0 });
    const window = new HumanQuietWindow(initial);
    expect(window.isQuiet({ ...initial, idleForMs: 799 })).toBe(false);
    expect(window.isQuiet({ ...initial, idleForMs: 800 })).toBe(true);
  });
  it('does not shorten quiet time when the wall timestamp appears old', () => {
    const initial = activity({ lastAt: 1, idleForMs: 0 });
    const window = new HumanQuietWindow(initial);
    expect(needsHumanQuiet(initial)).toBe(true);
    expect(window.isQuiet({ ...initial, idleForMs: 400 })).toBe(false);
  });
  it('keeps a held input active regardless of elapsed time and waits after release', () => {
    const held = activity({ isInteracting: true, idleForMs: 100_000 });
    const window = new HumanQuietWindow(held);
    expect(window.isQuiet(held)).toBe(false);
    expect(window.isQuiet({ ...held, isInteracting: false, idleForMs: 0 })).toBe(false);
    expect(window.isQuiet({ ...held, isInteracting: false, idleForMs: 800 })).toBe(true);
  });
  it.each([-86_400_000, 86_400_000])('times legacy metadata locally despite wall offset %s', offset => {
    let now = 0; const initial = activity({ lastAt: Date.now() + offset });
    const window = new HumanQuietWindow(initial, () => now);
    now = 799; expect(window.isQuiet(initial)).toBe(false);
    now = 800; expect(window.isQuiet(initial)).toBe(true);
  });
  it('restarts the legacy window on new activity even when wall timestamps collide', () => {
    let now = 0; const initial = activity(); const window = new HumanQuietWindow(initial, () => now);
    now = 799; expect(window.isQuiet(initial)).toBe(false);
    const next = { ...initial, sequence: 2 }; expect(window.isQuiet(next)).toBe(false);
    now = 1598; expect(window.isQuiet(next)).toBe(false);
    now = 1599; expect(window.isQuiet(next)).toBe(true);
  });
  it('observes a legacy hold release even if the host does not timestamp it', () => {
    let now = 0; const initial = activity({ lastAt: 0, isInteracting: true });
    const window = new HumanQuietWindow(initial, () => now);
    now = 1000; expect(window.isQuiet(initial)).toBe(false);
    const released = { ...initial, isInteracting: false }; expect(window.isQuiet(released)).toBe(false);
    now = 1799; expect(window.isQuiet(released)).toBe(false);
    now = 1800; expect(window.isQuiet(released)).toBe(true);
  });
  it('rejects invalid durations instead of treating them as quiet', () => {
    for (const idleForMs of [NaN, Infinity, -1]) {
      const initial = activity({ idleForMs });
      expect(needsHumanQuiet(initial)).toBe(true);
      expect(new HumanQuietWindow(initial).isQuiet(initial)).toBe(false);
    }
    expect(new HumanQuietWindow(activity({ lastAt: NaN })).isQuiet(activity({ lastAt: NaN }))).toBe(false);
  });
  it('preserves the no-event sentinel and a collector window that is already quiet', () => {
    const none = activity({ sequence: 0, lastAt: 0 });
    expect(needsHumanQuiet(none)).toBe(false); expect(new HumanQuietWindow(none).isQuiet(none)).toBe(true);
    const quiet = activity({ idleForMs: 800 });
    expect(needsHumanQuiet(quiet)).toBe(false); expect(new HumanQuietWindow(quiet).isQuiet(quiet)).toBe(true);
  });
});

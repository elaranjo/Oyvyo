import { describe, it, expect } from 'vitest';
import { WindowInputActivity } from '../main/window_input_activity';

describe('native input across surfaces of one window', () => {
  it('holds through a surface switch and matches release in another surface', () => {
    let tick = 0; const state = new WindowInputActivity(() => tick, () => 123);
    expect(state.key(1, { type: 'keyDown', code: 'KeyH' })).toBe('activity');
    tick = 2000; expect(state.snapshot()).toEqual({ isInteracting: true, lastAt: 123, idleForMs: 2000 });
    expect(state.key(2, { type: 'keyUp', code: 'KeyH' })).toBe('release');
    expect(state.snapshot()).toEqual({ isInteracting: false, lastAt: 123, idleForMs: 0 });
  });
  it('does not let an unrelated release reset the quiet clock', () => {
    let tick = 0; const state = new WindowInputActivity(() => tick);
    state.key(1, { type: 'keyDown', code: 'KeyH' }); tick = 500;
    expect(state.key(2, { type: 'keyUp', code: 'KeyK' })).toBe('none');
    expect(state.snapshot().idleForMs).toBe(500);
    expect(state.isInteracting).toBe(true);
  });
  it('keeps its quiet clock while excluding a held browser-chrome source', () => {
    let tick = 0; const state = new WindowInputActivity(() => tick, () => 123);
    state.key(1, { type: 'keyDown', code: 'Enter' });
    tick = 900;
    expect(state.snapshot(1)).toEqual({ isInteracting: false, lastAt: 123, idleForMs: 900 });
    expect(state.snapshot()).toMatchObject({ isInteracting: true, idleForMs: 900 });
  });
  it('reports activity only for the page source that owns the task', () => {
    let tick = 0; const state = new WindowInputActivity(() => tick, () => 123);
    state.key(10, { type: 'keyDown', code: 'KeyA' }); // Browser chrome
    state.mouse(20, { type: 'mouseDown', button: 'left' }); // Another page
    expect(state.snapshotFor(30)).toEqual({ isInteracting: false });
    expect(state.snapshotFor(10)).toMatchObject({ isInteracting: true });
    expect(state.snapshotFor(20)).toMatchObject({ isInteracting: true });

    tick = 500;
    state.key(20, { type: 'keyDown', code: 'KeyB' });
    expect(state.snapshotFor(30)).toEqual({ isInteracting: false });
    expect(state.snapshotFor(20)).toMatchObject({ isInteracting: true, idleForMs: 0 });
  });
  it('updates the original page quiet clock when a held input is released in chrome', () => {
    let tick = 0; const state = new WindowInputActivity(() => tick, () => 123);
    state.key(20, { type: 'keyDown', code: 'KeyA' });
    tick = 400;
    expect(state.key(10, { type: 'keyUp', code: 'KeyA' })).toBe('release');
    expect(state.snapshotFor(20)).toEqual({ isInteracting: false, lastAt: 123, idleForMs: 0 });
    expect(state.snapshotFor(10)).toEqual({ isInteracting: false, lastAt: 123, idleForMs: 0 });
  });
  it('retires only holds owned by a destroyed source', () => {
    const state = new WindowInputActivity();
    state.key(1, { type: 'keyDown', code: 'KeyH' }); state.key(2, { type: 'keyDown', code: 'KeyK' });
    expect(state.retire(1)).toBe(true); expect(state.isInteracting).toBe(true);
    expect(state.retire(1)).toBe(false); expect(state.key(3, { type: 'keyUp', code: 'KeyK' })).toBe('release');
    expect(state.isInteracting).toBe(false);
  });
  it('keeps repeat ownership bounded and releases a mouse across surfaces', () => {
    const state = new WindowInputActivity();
    for (let i = 0; i < 1000; i++) state.key(i, { type: 'keyDown', code: 'KeyH' });
    state.retire(999); expect(state.isInteracting).toBe(true); state.retire(0); expect(state.isInteracting).toBe(false);
    state.mouse(1, { type: 'mouseDown', button: 'left' });
    expect(state.mouse(2, { type: 'mouseMove' })).toBe('activity');
    expect(state.mouse(2, { type: 'mouseUp', button: 'left' })).toBe('release');
    expect(state.mouse(2, { type: 'mouseMove' })).toBe('none');
  });
  it('bounds key storage and fails closed on overflow until source retirement', () => {
    const state = new WindowInputActivity();
    for (let i = 0; i < 1000; i++) state.key(1, { type: 'keyDown', code: `Key${i}` });
    for (let i = 0; i < 64; i++) state.key(2, { type: 'keyUp', code: `Key${i}` });
    expect(state.isInteracting).toBe(true); expect(state.retire(1)).toBe(true); expect(state.isInteracting).toBe(false);
  });
  it('handles invalid identities conservatively and clears ambiguous overflow on window reset', () => {
    const state = new WindowInputActivity();
    state.key(1, { type: 'keyDown', key: 'x'.repeat(65) }); state.key(2, { type: 'keyDown' });
    state.retire(1); state.retire(2); expect(state.isInteracting).toBe(true);
    expect(state.reset()).toBe(true); expect(state.reset()).toBe(false); expect(state.isInteracting).toBe(false);
  });
  it('does not export keys, buttons, source ids or absolute monotonic ticks', () => {
    const state = new WindowInputActivity();state.key(999, { type: 'keyDown', key: 'private value' });
    expect(Object.keys(state.snapshot()).sort()).toEqual(['idleForMs', 'isInteracting', 'lastAt']);
    expect(JSON.stringify(state.snapshot())).not.toContain('private value');
  });
  it('keeps windows isolated and counts wheel/context menu without a held button', () => {
    const a = new WindowInputActivity(), b = new WindowInputActivity();
    expect(a.mouse(1, { type: 'mouseWheel' })).toBe('activity');
    expect(a.mouse(1, { type: 'contextMenu' })).toBe('activity');
    expect(a.isInteracting).toBe(false); expect(b.snapshot()).toEqual({ isInteracting: false });
  });
});

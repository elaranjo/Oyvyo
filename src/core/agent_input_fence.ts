/** Host-only action fence. It grants no input/consent authority; it can only
 * invalidate later input in an already authorized action. */
type Fence = { current: () => boolean; active: boolean };
const fences = new WeakMap<object, Set<Fence>>();
export class AgentInputInterruptedError extends Error {
  constructor() { super('Agent input interrupted; reobserve before further mutation'); this.name = 'AgentInputInterruptedError'; }
}
export function beginAgentInputFence(contents: object, current: () => boolean): () => void {
  const entries = fences.get(contents) ?? new Set<Fence>();
  if (entries.size >= 32) throw new Error('Agent input scope limit exceeded');
  const token: Fence = { current, active: true };
  entries.add(token); fences.set(contents, entries);
  return () => { token.active = false; entries.delete(token); if (!entries.size && fences.get(contents) === entries) fences.delete(contents); };
}
export function isAgentInputFenceCurrent(contents: object): boolean {
  for (const token of fences.get(contents) ?? []) { try { if (!token.active || !token.current()) return false; } catch { return false; } }
  return true;
}
/** While an action is invalid, scripts, focus, navigation and even preparatory
 * CDP reads must stop until its owner unwinds. Input owns its narrower release
 * rule; releasing remote object handles only frees host references. */
export function assertAgentActionCommandCurrent(contents: object, method: string): void {
  if (method.startsWith('Input.') || method === 'Runtime.releaseObjectGroup' || method === 'Runtime.releaseObject') return;
  if (!isAgentInputFenceCurrent(contents)) throw new AgentInputInterruptedError();
}
function keyId(p?: Record<string, unknown>): string | undefined {
  if (!p || typeof p.key !== 'string' || p.key.length > 64 || (typeof p.code === 'string' && p.code.length > 64)) return undefined;
  return JSON.stringify([p.key, typeof p.code === 'string' ? p.code : null,
    typeof p.windowsVirtualKeyCode === 'number' ? p.windowsVirtualKeyCode : null,
    typeof p.nativeVirtualKeyCode === 'number' ? p.nativeVirtualKeyCode : null]);
}
/** Cleanup is single-use and only for a confirmed down on this transport. It
 * can finish an already-started operation; it never proves its effect safe. */
export function createAgentInputGuard(contents: object, bindToAction = true) {
  const lineage = bindToAction ? [...(fences.get(contents) ?? [])] : [];
  const keys = new Set<string>(), buttons = new Map<string, {x: number; y: number}>();
  return {
    before(method: string, p?: Record<string, unknown>): void {
      if (!method.startsWith('Input.')) return;
      const active = fences.get(contents);
      const lineageCurrent = bindToAction ? (lineage.length ? lineage.every(token => token.active && active?.has(token)) : !active?.size) : !active?.size;
      if (!lineageCurrent) throw new AgentInputInterruptedError();
      const key = method === 'Input.dispatchKeyEvent' ? keyId(p) : undefined;
      const button = method === 'Input.dispatchMouseEvent' && typeof p?.button === 'string' ? p.button : undefined;
      const held = button && buttons.get(button);
      const keyRelease = p?.type === 'keyUp' && key !== undefined && keys.has(key);
      const pointerRelease = p?.type === 'mouseReleased' && held && p.x === held.x && p.y === held.y;
      if (!isAgentInputFenceCurrent(contents) && !keyRelease && !pointerRelease) throw new AgentInputInterruptedError();
      if (keyRelease) keys.delete(key!);
      if (pointerRelease) buttons.delete(button!);
      if (key && ['keyDown','rawKeyDown'].includes(String(p?.type)) && !keys.has(key) && keys.size >= 64) throw new Error('Agent held-key limit exceeded');
    },
    confirmed(method: string, p?: Record<string, unknown>): void {
      if (method === 'Input.dispatchKeyEvent' && ['keyDown','rawKeyDown'].includes(String(p?.type))) {
        const key = keyId(p); if (key) keys.add(key);
      }
      if (method === 'Input.dispatchMouseEvent' && p?.type === 'mousePressed' && ['left','right','middle'].includes(String(p.button)) &&
          typeof p.x === 'number' && Number.isFinite(p.x) && typeof p.y === 'number' && Number.isFinite(p.y)) buttons.set(String(p.button), {x:p.x,y:p.y});
    },
  };
}

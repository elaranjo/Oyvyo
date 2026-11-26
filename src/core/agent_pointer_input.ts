/** Expected host input only; never a user-consent or human-provenance proof.
 * Matching is single-use and scoped to one in-flight native CDP dispatch.
 * Extra, late or untagged events must remain visible to intervention handling. */
type PointerEvent = { type?: unknown; x?: unknown; y?: unknown; button?: unknown };
type Expected = { type: 'mouseDown' | 'mouseUp' | 'mouseWheel'; x: number; y: number; button?: string; consumed: boolean; expiresAt: number };
const pending = new WeakMap<object, Expected>();
function current(contents: object): Expected | undefined {
  const value = pending.get(contents);
  if (value && value.expiresAt <= performance.now()) { pending.delete(contents); return undefined; }
  return value;
}
export function beginAgentPointerInput(contents: object, method: string, params?: Record<string, unknown>): () => void {
  if (method !== 'Input.dispatchMouseEvent' || !params || !['mousePressed', 'mouseReleased', 'mouseWheel'].includes(String(params.type))) return () => {};
  if (typeof params.x !== 'number' || !Number.isFinite(params.x) || typeof params.y !== 'number' || !Number.isFinite(params.y)) return () => {};
  if (current(contents)) throw new Error('Concurrent agent pointer dispatch unavailable');
  const value: Expected = { type: params.type === 'mousePressed' ? 'mouseDown' : params.type === 'mouseReleased' ? 'mouseUp' : 'mouseWheel',
    x: params.x, y: params.y,
    ...(['mousePressed', 'mouseReleased'].includes(String(params.type)) ? { button: typeof params.button === 'string' ? params.button : 'none' } : {}),
    consumed: false, expiresAt: performance.now() + 1000 };
  pending.set(contents, value);
  return () => { if (pending.get(contents) === value) pending.delete(contents); };
}
export function clearAgentPointerInput(contents: object): void { pending.delete(contents); }
export function hasAgentPointerInput(contents: object): boolean { return current(contents) !== undefined; }
export function consumeAgentPointerInput(contents: object, input: PointerEvent): boolean {
  const value = current(contents);
  if (!value || value.consumed || input.type !== value.type || input.x !== value.x || input.y !== value.y ||
      (value.button !== undefined && input.button !== value.button)) return false;
  value.consumed = true;
  return true;
}

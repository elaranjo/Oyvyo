export type TargetOperation = 'click' | 'text' | 'select';

/** Serialized into Chromium. Requires the exact observed node and pointer location. */
export function targetIsActionable(target: { el: Element; rect: { x: number; y: number; width: number; height: number }; text?: string; value?: unknown; href?: string; label?: string | null } | undefined,
  point: { x: number; y: number }, operation: TargetOperation): boolean {
  if (!target?.el?.isConnected || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  const element = target.el as HTMLElement & Partial<HTMLInputElement>;
  if (target.href !== undefined && ((element as HTMLAnchorElement).href !== target.href || element.getAttribute('aria-label') !== target.label)) return false;
  if (element.innerText !== target.text || element.value !== target.value) return false;
  if (element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true') return false;
  if (operation === 'text') {
    if (element.readOnly || element.getAttribute('aria-readonly') === 'true') return false;
    const tag = element.tagName.toLowerCase();
    const input = tag === 'input' && !['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'].includes((element.type ?? '').toLowerCase());
    if (!input && tag !== 'textarea' && !element.isContentEditable) return false;
  }
  if (operation === 'select' && element.tagName !== 'SELECT') return false;
  let ancestor: Element | null = element;
  while (ancestor) {
    const view = ancestor.ownerDocument.defaultView;
    if (!view || ancestor.hasAttribute('inert') || ancestor.getAttribute('aria-disabled') === 'true') return false;
    const style = view.getComputedStyle(ancestor);
    if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0) return false;
    const root = ancestor.getRootNode();
    ancestor = ancestor.parentElement ?? (root.nodeType === 11 ? (root as ShadowRoot).host : null);
  }
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || !['x', 'y', 'width', 'height'].every(key => Math.abs(rect[key as keyof typeof target.rect] - target.rect[key as keyof typeof target.rect]) < 2)) return false;
  let x = rect.x + rect.width / 2;
  let y = rect.y + rect.height / 2;
  let node: Element = element;
  let view: Window | null = element.ownerDocument.defaultView;
  // A decorative descendant belongs to the observed control. A nested
  // control has its own activation/focus and must not inherit that authority.
  function ownsHit(hit: Element, owner: Element, x: number, y: number): boolean {
    let leaf = hit;
    // Ancestor host/frame phases already validated the original receiver in
    // its own root. Only the original control may acquire a deeper hit here.
    for (let depth = 0; owner === element && leaf.shadowRoot; depth++) {
      if (depth >= 32) return false;
      const nested = leaf.shadowRoot.elementFromPoint(x, y);
      if (!nested || nested === leaf) break;
      leaf = nested;
    }
    const native = new Set(['A','BUTTON','INPUT','SELECT','TEXTAREA','SUMMARY','IFRAME','OBJECT','EMBED']);
    const roles = new Set(['button','link','textbox','searchbox','combobox','checkbox','radio','switch','slider','spinbutton','scrollbar','tab','option','treeitem','menuitem','menuitemcheckbox','menuitemradio']);
    let cursor: Element | null = leaf;
    for (let depth = 0; cursor && depth < 128; depth++) {
      if (cursor === owner) return true;
      if (typeof cursor.tagName !== 'string') return false;
      const tag = cursor.tagName.toUpperCase(), role = cursor.getAttribute('role')?.trim().toLowerCase();
      if ((native.has(tag) && (tag !== 'A' || cursor.hasAttribute('href'))) ||
          ((tag === 'AUDIO' || tag === 'VIDEO') && cursor.hasAttribute('controls')) ||
          (role && role.split(/\s+/).some(token => roles.has(token))) || cursor.hasAttribute('tabindex') || cursor.hasAttribute('onclick') ||
          (cursor.hasAttribute('contenteditable') && cursor.getAttribute('contenteditable')?.trim().toLowerCase() !== 'false')) return false;
      const root = cursor.getRootNode();
      cursor = cursor.parentElement ?? (root.nodeType === 11 ? (root as ShadowRoot).host : null);
    }
    return false;
  }
  // Check each shadow root and containing frame, not just the top document.
  while (view) {
    if (x < 0 || y < 0 || x >= view.innerWidth || y >= view.innerHeight) return false;
    let root = node.getRootNode() as Document | ShadowRoot;
    while (true) {
      const hit = root.elementFromPoint(x, y);
      if (!hit || !ownsHit(hit, node, x, y)) return false;
      if (root.nodeType === 9) break;
      node = (root as ShadowRoot).host;
      root = node.getRootNode() as Document | ShadowRoot;
    }
    if (view === view.top) return Math.abs(x - point.x) < 2 && Math.abs(y - point.y) < 2;
    const frame = view.frameElement as HTMLElement | null;
    if (!frame?.isConnected || frame.ownerDocument.defaultView?.getComputedStyle(frame).transform !== 'none') return false;
    const bounds = frame.getBoundingClientRect();
    x += bounds.x + frame.clientLeft;
    y += bounds.y + frame.clientTop;
    node = frame;
    view = frame.ownerDocument.defaultView;
  }
  return false;
}
export const ACTIONABILITY_SOURCE = `(${targetIsActionable.toString()})`;

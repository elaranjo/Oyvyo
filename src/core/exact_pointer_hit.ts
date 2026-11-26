import { randomUUID } from 'node:crypto';
import type { Client } from 'chrome-remote-interface';
import type { PointerHit } from './agent_pointer_target';

/** Click eligibility of the actual hit. Readonly is not disabled; no text or
 * form value is read or returned. Fieldset's native legend exemption is left
 * to :disabled on the actual form control, not inferred from its container. */
export function pointerReceiverIsActionable(element: Element, containingFrames: readonly Element[] = []): boolean {
  try {
    let depth = 0;
    for (const receiver of [element, ...containingFrames]) {
      let node: Element | null = receiver;
      while (node) {
        if (++depth > 128 || !node.isConnected || node.hasAttribute('inert') || node.getAttribute('aria-disabled')?.trim().toLowerCase() === 'true' ||
            (node.tagName !== 'FIELDSET' && node.matches(':disabled'))) return false;
        if (!node.ownerDocument.defaultView) return false;
        // This function runs in the admitted isolated world. Do not call a
        // child window's potentially page-supplied getComputedStyle/frameElement.
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0) return false;
        const root: Node = node.getRootNode();
        node = node.parentElement ?? (root.nodeType === 11 ? (root as ShadowRoot).host : null);
      }
    }
    return true;
  } catch { /* Unavailable receiver state cannot admit a click. */ }
  return false;
}

/** Runs only in the admitted isolated world; no page-defined selector or code. */
function exactPointElement(x: number, y: number): Element | null {
  let root: Document | ShadowRoot = document;
  const containingFrames: Element[] = [];
  let hit = root.elementFromPoint(x, y);
  for (let depth = 0; hit && depth < 32; depth++) {
    if (hit.shadowRoot) {
      const nested = hit.shadowRoot.elementFromPoint(x, y);
      if (nested && nested !== hit) { root = hit.shadowRoot; hit = nested; continue; }
    }
    if (hit.tagName === 'IFRAME') {
      const frame = hit as HTMLIFrameElement;
      if (getComputedStyle(frame).transform !== 'none') return null;
      containingFrames.push(frame);
      const child = frame.contentDocument;
      if (!child) return null;
      const bounds = frame.getBoundingClientRect();
      x -= bounds.x + frame.clientLeft; y -= bounds.y + frame.clientTop;
      root = child; hit = root.elementFromPoint(x, y); continue;
    }
    return pointerReceiverIsActionable(hit, containingFrames) ? hit : null;
  }
  return null;
}

/** No remote object escapes this read. The caller authenticates context/document
 * before and after, including invalidation during object-group release. */
export async function readExactPointerHit(client: Client, contextId: number, frameId: string, point: { x: number; y: number }): Promise<PointerHit | undefined> {
  const objectGroup = `oyvyo-pointer-${randomUUID()}`;
  try {
    const resolve = async () => {
      const result = await client.Runtime.evaluate({ expression: `(() => { const pointerReceiverIsActionable = ${pointerReceiverIsActionable.toString()}; return (${exactPointElement.toString()})(${JSON.stringify(point.x)},${JSON.stringify(point.y)}); })()`,
        contextId, objectGroup, returnByValue: false });
      if (result.exceptionDetails || !result.result.objectId) return undefined;
      const { node } = await client.DOM.describeNode({ objectId: result.result.objectId, depth: 0, pierce: false });
      return Number.isSafeInteger(node.backendNodeId) && node.backendNodeId > 0 ? node.backendNodeId : undefined;
    };
    const backendNodeId = await resolve();
    if (!backendNodeId) return undefined;
    const { model } = await client.DOM.getBoxModel({ backendNodeId });
    if (!model || !Array.isArray(model.border) || model.border.length !== 8 || !model.border.every(Number.isFinite) || !Number.isFinite(model.width) || !Number.isFinite(model.height) || model.width <= 0 || model.height <= 0) return undefined;
    if (await resolve() !== backendNodeId) return undefined;
    return { backendNodeId, frameId, border: [...model.border] };
  } catch { return undefined; }
  finally { try { await client.Runtime.releaseObjectGroup({ objectGroup }); } catch { /* Context destruction still requires the caller's document fence. */ } }
}

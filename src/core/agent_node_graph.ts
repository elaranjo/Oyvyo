import { createHash } from 'node:crypto';
import type { Client } from 'chrome-remote-interface';

export type AgentNodeGraphReference = Readonly<{ kind: 'agent-node-graph-v1' }>;

/** Numeric input eligibility only. Runs in the admitted isolated world; never
 * calls a page window's style function or reads form values/text. */
export function nodeInputState(element: Element): number[] | null {
  try {
    const style = getComputedStyle(element);
    const opacity = Number(style.opacity), automaticStack = style.zIndex === 'auto';
    const stack = automaticStack ? 0 : Number(style.zIndex);
    if (!Number.isFinite(opacity) || !Number.isFinite(stack)) return null;
    return [style.display === 'none' ? 0 : 1, style.visibility === 'visible' ? 1 : 0,
      opacity, style.pointerEvents === 'none' ? 0 : 1,
      element.hasAttribute('inert') ? 1 : 0, element.matches(':disabled') ? 1 : 0,
      element.getAttribute('aria-disabled')?.trim().toLowerCase() === 'true' ? 1 : 0,
      (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') && (element as HTMLInputElement).readOnly ? 1 : 0,
      automaticStack ? 1 : 0, stack];
  } catch { return null; }
}

interface PresentationStore {
  presentation: WeakMap<Element, { css: string; revision: number }>;
  presentationUnits: number;
  nextPresentation: number;
}

/** Compare computed presentation inside the private world. Only a monotonic
 * revision leaves it; CSS stays in a bounded, document-local weak cache. */
export function nodePresentationRevision(element: Element, store: PresentationStore): number | null {
  try {
    const parts: unknown[] = [];
    let units = 0;
    for (const pseudo of [null, '::before', '::after']) {
      const style = getComputedStyle(element, pseudo);
      if (pseudo && (style.content === 'none' || style.content === 'normal')) {
        parts.push([pseudo, style.content]); continue;
      }
      if (!Number.isSafeInteger(style.length) || style.length < 0 || style.length > 1024) return null;
      const properties: string[][] = [];
      for (let i = 0; i < style.length; i++) {
        const name = style.item(i), value = style.getPropertyValue(name);
        units += name.length + value.length;
        if (units > 131072) return null;
        properties.push([name, value]);
      }
      parts.push([pseudo, properties]);
    }
    const css = JSON.stringify(parts);
    if (css.length > 131072) return null;
    const previous = store.presentation.get(element);
    if (previous?.css === css) return previous.revision;
    const retained = store.presentationUnits - (previous?.css.length ?? 0) + css.length;
    if (!Number.isSafeInteger(store.nextPresentation) || store.nextPresentation <= 0) return null;
    if (retained > 4 * 1024 * 1024) {
      // Accounting is conservative after weak keys are collected. Retire the
      // cache, without reusing revisions; this read must fail closed.
      store.presentation = new WeakMap(); store.presentationUnits = 0;
      return null;
    }
    const revision = store.nextPresentation++;
    store.presentation.set(element, { css, revision }); store.presentationUnits = retained;
    return revision;
  } catch { return null; }
}

/** Isolated-world identity, numeric layout and input state: no text, values,
 * CSS strings or pixels returned or retained in the host lease. */
export const AGENT_NODE_GRAPH_SOURCE = `(() => {
  const nodeInputState = ${nodeInputState.toString()};
  const nodePresentationRevision = ${nodePresentationRevision.toString()};
  const key = Symbol.for('oyvyo.agent.node-graph.v1');
  const store = globalThis[key] || (globalThis[key] = { ids: new WeakMap(), next: 1 });
  if (!store.presentation) { store.presentation = new WeakMap(); store.presentationUnits = 0; store.nextPresentation = 1; }
  const output = [], stack = [[document, 0]], seen = new Set();
  while (stack.length) {
    const [node, parent] = stack.pop();
    if (seen.has(node)) continue;
    seen.add(node);
    if (output.length >= 20000 || !Number.isSafeInteger(store.next)) return null;
    let id = store.ids.get(node);
    if (!id) { id = store.next++; store.ids.set(node, id); }
    const layout = [], input = node.nodeType === 1 ? nodeInputState(node) : [];
    if (!input) return null;
    const presentation = node.nodeType === 1 ? nodePresentationRevision(node, store) : 0;
    if (presentation === null) return null;
    if (node.nodeType === 1) {
      const rects = node.getClientRects();
      if (rects.length > 64) return null;
      for (const rect of rects) layout.push(rect.x, rect.y, rect.width, rect.height);
    } else if (node.nodeType === 9 && node.documentElement) {
      const root = node.documentElement;
      layout.push(root.clientWidth, root.clientHeight, root.scrollLeft, root.scrollTop);
    }
    output.push([id, parent, layout, input, presentation]);
    if (node.nodeType === 1) {
      if (node.shadowRoot) stack.push([node.shadowRoot, id]);
      if (node.tagName === 'IFRAME') { try { if (node.contentDocument) stack.push([node.contentDocument, id]); } catch {} }
    }
    for (let child = node.lastChild; child; child = child.previousSibling) stack.push([child, id]);
  }
  return output;
})()`;

/** Leases retain only a digest and an authenticated document reader. A copied
 * public reference cannot acquire a lease or authorize input. */
export class AgentNodeGraphs {
  private readonly references = new WeakMap<AgentNodeGraphReference, { client: Client; digest: string; valid: () => Promise<boolean>; read: () => Promise<unknown> }>();
  private async digest(valid: () => Promise<boolean>, read: () => Promise<unknown>): Promise<string | undefined> {
    try {
      if (!await valid()) return undefined;
      const value = await read();
      if (!Array.isArray(value) || !value.length || value.length > 20_000) return undefined;
      const ids = new Set<number>();
      for (const entry of value) {
        if (!Array.isArray(entry) || ![2, 3, 4, 5].includes(entry.length) || !Number.isSafeInteger(entry[0]) || entry[0] <= 0 ||
            !Number.isSafeInteger(entry[1]) || entry[1] < 0 || ids.has(entry[0]) ||
            (ids.size === 0 ? entry[1] !== 0 : !ids.has(entry[1]))) return undefined;
        if (entry.length >= 3 && (!Array.isArray(entry[2]) || entry[2].length > 256 || entry[2].length % 4 !== 0 ||
            !entry[2].every((coordinate: unknown) => typeof coordinate === 'number' && Number.isFinite(coordinate)))) return undefined;
        if (entry.length >= 4 && (!Array.isArray(entry[3]) || ![0, 10].includes(entry[3].length) ||
            !entry[3].every((value: unknown, index: number) => typeof value === 'number' && Number.isFinite(value) &&
              ([2, 9].includes(index) || value === 0 || value === 1)))) return undefined;
        if (entry.length === 5 && (!Number.isSafeInteger(entry[4]) || entry[4] < 0 || (entry[3].length === 10 && entry[4] === 0))) return undefined;
        ids.add(entry[0]);
      }
      if (!await valid()) return undefined;
      return createHash('sha256').update(JSON.stringify(value)).digest('hex');
    } catch { return undefined; }
  }
  public async capture(client: Client, valid: () => Promise<boolean>, read: () => Promise<unknown>): Promise<AgentNodeGraphReference | undefined> {
    const digest = await this.digest(valid, read);
    if (!digest) return undefined;
    const reference = Object.freeze({ kind: 'agent-node-graph-v1' as const });
    this.references.set(reference, { client, digest, valid, read });
    return reference;
  }
  public retire(reference: AgentNodeGraphReference): void { this.references.delete(reference); }
  public async isCurrent(client: Client, reference: AgentNodeGraphReference): Promise<boolean> {
    const lease = this.references.get(reference);
    return Boolean(lease && lease.client === client && await this.digest(lease.valid, lease.read) === lease.digest && this.references.get(reference) === lease);
  }
}

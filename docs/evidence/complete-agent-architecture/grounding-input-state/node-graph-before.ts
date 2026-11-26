import { createHash } from 'node:crypto';
import type { Client } from 'chrome-remote-interface';

export type AgentNodeGraphReference = Readonly<{ kind: 'agent-node-graph-v1' }>;

/** Isolated-world identity and numeric layout: no text, values, CSS strings or pixels. */
export const AGENT_NODE_GRAPH_SOURCE = `(() => {
  const key = Symbol.for('oyvyo.agent.node-graph.v1');
  const store = globalThis[key] || (globalThis[key] = { ids: new WeakMap(), next: 1 });
  const output = [], stack = [[document, 0]], seen = new Set();
  while (stack.length) {
    const [node, parent] = stack.pop();
    if (seen.has(node)) continue;
    seen.add(node);
    if (output.length >= 20000 || !Number.isSafeInteger(store.next)) return null;
    let id = store.ids.get(node);
    if (!id) { id = store.next++; store.ids.set(node, id); }
    const layout = [];
    if (node.nodeType === 1) {
      const rects = node.getClientRects();
      if (rects.length > 64) return null;
      for (const rect of rects) layout.push(rect.x, rect.y, rect.width, rect.height);
    } else if (node.nodeType === 9 && node.documentElement) {
      const root = node.documentElement;
      layout.push(root.clientWidth, root.clientHeight, root.scrollLeft, root.scrollTop);
    }
    output.push([id, parent, layout]);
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
        if (!Array.isArray(entry) || (entry.length !== 2 && entry.length !== 3) || !Number.isSafeInteger(entry[0]) || entry[0] <= 0 ||
            !Number.isSafeInteger(entry[1]) || entry[1] < 0 || ids.has(entry[0]) ||
            (ids.size === 0 ? entry[1] !== 0 : !ids.has(entry[1]))) return undefined;
        if (entry.length === 3 && (!Array.isArray(entry[2]) || entry[2].length > 256 || entry[2].length % 4 !== 0 ||
            !entry[2].every((coordinate: unknown) => typeof coordinate === 'number' && Number.isFinite(coordinate)))) return undefined;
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

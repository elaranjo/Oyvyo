"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentNodeGraphs = exports.AGENT_NODE_GRAPH_SOURCE = void 0;
exports.nodeInputState = nodeInputState;
const node_crypto_1 = require("node:crypto");
/** Numeric input eligibility only. Runs in the admitted isolated world; never
 * calls a page window's style function or reads form values/text. */
function nodeInputState(element) {
    try {
        const style = getComputedStyle(element);
        const opacity = Number(style.opacity), automaticStack = style.zIndex === 'auto';
        const stack = automaticStack ? 0 : Number(style.zIndex);
        if (!Number.isFinite(opacity) || !Number.isFinite(stack))
            return null;
        return [style.display === 'none' ? 0 : 1, style.visibility === 'visible' ? 1 : 0,
            opacity, style.pointerEvents === 'none' ? 0 : 1,
            element.hasAttribute('inert') ? 1 : 0, element.matches(':disabled') ? 1 : 0,
            element.getAttribute('aria-disabled')?.trim().toLowerCase() === 'true' ? 1 : 0,
            (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') && element.readOnly ? 1 : 0,
            automaticStack ? 1 : 0, stack];
    }
    catch {
        return null;
    }
}
/** Isolated-world identity, numeric layout and input state: no text, values,
 * CSS strings or pixels returned or retained in the host lease. */
exports.AGENT_NODE_GRAPH_SOURCE = `(() => {
  const nodeInputState = ${nodeInputState.toString()};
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
    const layout = [], input = node.nodeType === 1 ? nodeInputState(node) : [];
    if (!input) return null;
    if (node.nodeType === 1) {
      const rects = node.getClientRects();
      if (rects.length > 64) return null;
      for (const rect of rects) layout.push(rect.x, rect.y, rect.width, rect.height);
    } else if (node.nodeType === 9 && node.documentElement) {
      const root = node.documentElement;
      layout.push(root.clientWidth, root.clientHeight, root.scrollLeft, root.scrollTop);
    }
    output.push([id, parent, layout, input]);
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
class AgentNodeGraphs {
    references = new WeakMap();
    async digest(valid, read) {
        try {
            if (!await valid())
                return undefined;
            const value = await read();
            if (!Array.isArray(value) || !value.length || value.length > 20_000)
                return undefined;
            const ids = new Set();
            for (const entry of value) {
                if (!Array.isArray(entry) || ![2, 3, 4].includes(entry.length) || !Number.isSafeInteger(entry[0]) || entry[0] <= 0 ||
                    !Number.isSafeInteger(entry[1]) || entry[1] < 0 || ids.has(entry[0]) ||
                    (ids.size === 0 ? entry[1] !== 0 : !ids.has(entry[1])))
                    return undefined;
                if (entry.length >= 3 && (!Array.isArray(entry[2]) || entry[2].length > 256 || entry[2].length % 4 !== 0 ||
                    !entry[2].every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate))))
                    return undefined;
                if (entry.length === 4 && (!Array.isArray(entry[3]) || ![0, 10].includes(entry[3].length) ||
                    !entry[3].every((value, index) => typeof value === 'number' && Number.isFinite(value) &&
                        ([2, 9].includes(index) || value === 0 || value === 1))))
                    return undefined;
                ids.add(entry[0]);
            }
            if (!await valid())
                return undefined;
            return (0, node_crypto_1.createHash)('sha256').update(JSON.stringify(value)).digest('hex');
        }
        catch {
            return undefined;
        }
    }
    async capture(client, valid, read) {
        const digest = await this.digest(valid, read);
        if (!digest)
            return undefined;
        const reference = Object.freeze({ kind: 'agent-node-graph-v1' });
        this.references.set(reference, { client, digest, valid, read });
        return reference;
    }
    retire(reference) { this.references.delete(reference); }
    async isCurrent(client, reference) {
        const lease = this.references.get(reference);
        return Boolean(lease && lease.client === client && await this.digest(lease.valid, lease.read) === lease.digest && this.references.get(reference) === lease);
    }
}
exports.AgentNodeGraphs = AgentNodeGraphs;
//# sourceMappingURL=agent_node_graph.js.map
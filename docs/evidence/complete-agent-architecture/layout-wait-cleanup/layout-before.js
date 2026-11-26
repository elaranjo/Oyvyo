"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.layoutStabilityExpression = layoutStabilityExpression;
/** Read-only, bounded layout sample in AgentWorld. Stability is advisory:
 * pixels, closed shadow roots and child-document contents need their own proof. */
function layoutStabilityExpression(timeoutMs) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
        throw new Error('Invalid layout deadline');
    return `new Promise(resolve => {
    let finished = false, frame, timer, previous, unchanged = 0;
    const nodes = new WeakMap(); let nextId = 0;
    const finish = value => {
      if (finished) return;
      finished = true; cancelAnimationFrame(frame); clearTimeout(timer); resolve(value);
    };
    const started = performance.now();
    const sample = () => {
      const result = [innerWidth, innerHeight, scrollX, scrollY];
      const roots = [document]; let visited = 0;
      for (let rootIndex = 0; rootIndex < roots.length; rootIndex++) {
        const walker = document.createTreeWalker(roots[rootIndex], NodeFilter.SHOW_ELEMENT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          // Decline a global stability claim when the bounded sample is partial.
          if (++visited > 2048) return undefined;
          if (node.shadowRoot) roots.push(node.shadowRoot);
          if (!nodes.has(node)) nodes.set(node, ++nextId);
          const r = node.getBoundingClientRect();
          // Hidden boxes do not affect the current rendered layout.
          if (r.width || r.height) result.push(nodes.get(node), r.x, r.y, r.width, r.height,
            node.scrollLeft, node.scrollTop, node.scrollWidth, node.scrollHeight);
        }
      }
      return JSON.stringify(result);
    };
    const check = () => {
      if (finished) return;
      if (performance.now() - started >= ${timeoutMs}) { finish(false); return; }
      try {
        const current = sample();
        if (performance.now() - started >= ${timeoutMs}) { finish(false); return; }
        if (current === undefined) { finish(false); return; }
        unchanged = current === previous ? unchanged + 1 : 0;
        previous = current;
        if (unchanged >= 3) { finish(true); return; }
        frame = requestAnimationFrame(check);
      } catch { finish(false); }
    };
    timer = setTimeout(() => finish(false), ${timeoutMs});
    frame = requestAnimationFrame(check);
  })`;
}
//# sourceMappingURL=layout_stability.js.map
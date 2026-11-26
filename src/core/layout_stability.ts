/** Private-world bounded geometry sample. Retirement cancels both RAF/timer
 * and prevents delayed begin; the signal remains advisory for observed layout. */
export const LAYOUT_STABILITY_SOURCE = `(() => {
  const key = Symbol.for('oyvyo.agent.layout.silence.v1');
  if (globalThis[key]) return globalThis[key];
  const active = new Map(); let retiredThrough = 0;
  const valid = value => Number.isSafeInteger(value) && value > 0;
  const api = Object.freeze({
    begin(generation, timeoutMs) {
      if (!valid(generation) || generation <= retiredThrough || active.has(generation) || active.size >= 4 ||
          !valid(timeoutMs) || timeoutMs > 30000) return Promise.resolve(false);
      return new Promise(resolve => {
    let finished = false, frame, timer, previous, unchanged = 0;
    const nodes = new WeakMap(); let nextId = 0;
    const finish = value => {
      if (finished) return;
      finished = true;
      try { cancelAnimationFrame(frame); } catch { value = false; }
      try { clearTimeout(timer); } catch { value = false; }
      active.delete(generation); resolve(value);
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
      if (performance.now() - started >= timeoutMs) { finish(false); return; }
      try {
        const current = sample();
        if (performance.now() - started >= timeoutMs) { finish(false); return; }
        if (current === undefined) { finish(false); return; }
        unchanged = current === previous ? unchanged + 1 : 0;
        previous = current;
        if (unchanged >= 3) { finish(true); return; }
        frame = requestAnimationFrame(check);
      } catch { finish(false); }
    };
    active.set(generation, () => finish(false));
    try {
      timer = setTimeout(() => finish(false), timeoutMs);
      frame = requestAnimationFrame(check);
    } catch { finish(false); }
      });
    },
    retire(generation) {
      if (!valid(generation)) return false;
      retiredThrough = Math.max(retiredThrough, generation);
      for (const [id, stop] of active) if (id <= retiredThrough) stop();
      return true;
    },
    pending() { return active.size; }
  });
  Object.defineProperty(globalThis, key, { value: api }); return api;
})()`;

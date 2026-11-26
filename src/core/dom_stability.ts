/** Evaluated only in this manager's AgentWorld. A monotonic retirement floor
 * prevents a cancelled, delayed begin from installing another observer. */
export const DOM_STABILITY_SOURCE = `(() => {
  const key = Symbol.for('oyvyo.agent.dom.silence.v1');
  if (globalThis[key]) return globalThis[key];
  const active = new Map(); let retiredThrough = 0;
  const valid = value => Number.isSafeInteger(value) && value > 0;
  const api = Object.freeze({
    begin(generation, silenceMs, timeoutMs) {
      if (!valid(generation) || generation <= retiredThrough || active.has(generation) || active.size >= 4 ||
          !valid(silenceMs) || silenceMs > 30000 || !valid(timeoutMs) || timeoutMs > 30000) return Promise.resolve(false);
      return new Promise(resolve => {
        let observer, quiet, deadlineTimer, closed = false;
        const deadline = performance.now() + timeoutMs;
        const finish = value => {
          if (closed) return;
          closed = true; clearTimeout(quiet); clearTimeout(deadlineTimer);
          try { observer?.disconnect(); } catch { value = false; }
          active.delete(generation); resolve(value);
        };
        const reset = () => {
          if (closed) return;
          clearTimeout(quiet);
          quiet = setTimeout(() => finish(performance.now() < deadline), silenceMs);
        };
        active.set(generation, () => finish(false));
        try {
          observer = new MutationObserver(reset);
          observer.observe(document.documentElement || document.body, {
            childList: true, subtree: true, attributes: true, characterData: true
          });
          deadlineTimer = setTimeout(() => finish(false), timeoutMs); reset();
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

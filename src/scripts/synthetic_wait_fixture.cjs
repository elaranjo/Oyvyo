/** A single bounded transition for a synthetic browser benchmark. */
function createSyntheticWaitFixture(delayMs, now = () => performance.now()) {
  if (!Number.isSafeInteger(delayMs) || delayMs < 1 || delayMs > 120000) throw new RangeError('Invalid wait fixture delay');
  let startedAt;
  return {
    start() {
      if (startedAt !== undefined) throw new Error('Wait fixture already started');
      startedAt = now();
      if (!Number.isFinite(startedAt)) throw new Error('Invalid wait fixture clock');
    },
    observe() {
      if (startedAt === undefined) return { started: false, ready: false };
      const elapsedMs = now() - startedAt;
      if (!Number.isFinite(elapsedMs) || elapsedMs < 0) throw new Error('Invalid wait fixture clock');
      return { started: true, ready: elapsedMs >= delayMs, elapsedMs };
    },
  };
}
module.exports = { createSyntheticWaitFixture };

import { describe, expect, it } from 'vitest';

const { validPostTaskReleaseBoundary } = require('../scripts/chat_benchmark_observation.cjs') as {
  validPostTaskReleaseBoundary: (measurement: unknown) => boolean;
};

describe('post-task resource sampling boundary', () => {
  it('accepts a confirmed terminal outcome', () => {
    expect(validPostTaskReleaseBoundary({ terminalMs: 125, outcome: 'completed', rendererBusy: false, rendererHasError: false, cancelControlVisible: false })).toBe(true);
  });

  it.each(['failed', 'suspended', 'cancelled', 'awaiting_clarification', 'awaiting_user'])('accepts settled outcome %s', outcome => {
    expect(validPostTaskReleaseBoundary({ terminalMs: 125, outcome, rendererBusy: false, rendererHasError: false, cancelControlVisible: false })).toBe(true);
  });

  it.each([
    undefined,
    null,
    {},
    { terminalMs: null, outcome: 'completed' },
    { terminalMs: -1, outcome: 'completed' },
    { terminalMs: Number.NaN, outcome: 'completed' },
    { terminalMs: 125, outcome: 'unknown' },
    { terminalMs: 125, outcome: 'completed', rendererBusy: true, rendererHasError: false, cancelControlVisible: false },
    { terminalMs: 125, outcome: 'completed', rendererBusy: false, rendererHasError: true, cancelControlVisible: false },
    { terminalMs: 125, outcome: 'completed', rendererBusy: false, rendererHasError: false, cancelControlVisible: true },
  ])('rejects a missing or invalid terminal boundary: %s', measurement => {
    expect(validPostTaskReleaseBoundary(measurement)).toBe(false);
  });
});

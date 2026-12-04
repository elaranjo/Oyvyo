const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSyntheticWaitFixture } = require('./synthetic_wait_fixture.cjs');
test('wait transition begins only after the measured request and stays ready after its deadline', () => {
  let clock = 100;
  const fixture = createSyntheticWaitFixture(50, () => clock);
  assert.deepEqual(fixture.observe(), { started: false, ready: false });
  clock = 10000; fixture.start();
  clock = 10049; assert.deepEqual(fixture.observe(), { started: true, ready: false, elapsedMs: 49 });
  clock = 10050; assert.deepEqual(fixture.observe(), { started: true, ready: true, elapsedMs: 50 });
  clock = 11000; assert.equal(fixture.observe().ready, true);
  assert.throws(() => fixture.start(), /already started/);
});
test('rejects invalid delays and a clock that goes backward', () => {
  for (const delay of [0, -1, 1.5, 120001, NaN]) assert.throws(() => createSyntheticWaitFixture(delay));
  let clock = 10; const fixture = createSyntheticWaitFixture(1, () => clock);
  fixture.start(); clock = 9; assert.throws(() => fixture.observe(), /clock/);
});

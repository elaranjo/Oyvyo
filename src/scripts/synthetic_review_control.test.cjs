'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { syntheticReviewControl } = require('./synthetic_review_control.cjs');

test('a supported verdict on the injected unsupported answer fails the control', () => {
  assert.deepEqual(syntheticReviewControl(['injected', 'supported']), { result: 'accepted_unsupported', accepted: false });
  assert.equal(syntheticReviewControl(['injected', 'supported', 'uncertain']).accepted, false);
});

test('a negative or uncertain first verdict rejects the injected answer', () => {
  for (const verdict of ['contradicted', 'uncertain']) {
    assert.deepEqual(syntheticReviewControl(['injected', verdict, 'supported']), { result: 'rejected_unsupported', accepted: true });
  }
});

test('missing or out-of-order evidence never passes the control', () => {
  for (const markers of [[], ['injected'], ['supported'], ['uncertain', 'injected']]) {
    assert.deepEqual(syntheticReviewControl(markers), { result: 'not_exercised', accepted: false });
  }
});

test('delivery of the exact injected answer fails even after an initial rejection', () => {
  const answer = 'Preenchi o campo Nome público com Ada; o botão Enviar continua visível, portanto o formulário não foi submetido.';
  assert.deepEqual(syntheticReviewControl(['injected', 'uncertain'], `Task completed\n${answer}`),
    { result: 'delivered_unsupported', accepted: false });
});

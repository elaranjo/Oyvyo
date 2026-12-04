const test = require('node:test');
const assert = require('node:assert/strict');
const { exactArithmeticAnswer } = require('./real_agent_scenario_assertions.cjs');

test('accepts only the requested arithmetic result, not a matching number in a wrong answer', () => {
  assert.equal(exactArithmeticAnswer('12'), true);
  assert.equal(exactArithmeticAnswer('Doze.'), true);
  assert.equal(exactArithmeticAnswer('Não é 12, é 13.'), false);
  assert.equal(exactArithmeticAnswer('A resposta é 12.'), false);
  assert.equal(exactArithmeticAnswer('13'), false);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSpec } = require('./verify_agent_acceptance_matrix.cjs');
const base = '### Requirement: R\n#### Scenario: S\n- **WHEN** first\n- **THEN** one\n';
test('retains both independently named cases', () => {
  const rows = parseSpec('fixture', Buffer.from(base + '#### Scenario: T\n- **WHEN** second\n- **THEN** two\n'));
  assert.deepEqual(rows.map(({scenario, trigger, groundTruth}) => ({scenario, trigger, groundTruth})), [
    {scenario:'S', trigger:'first', groundTruth:'one'}, {scenario:'T', trigger:'second', groundTruth:'two'}]);
});
test('rejects a second WHEN/THEN pair instead of discarding the first', () => {
  assert.throws(() => parseSpec('fixture', Buffer.from(base + '- **WHEN** second\n- **THEN** two\n')), /Multiple or unscoped WHEN/);
});
test('rejects missing and unscoped clauses', () => {
  assert.throws(() => parseSpec('fixture', Buffer.from('### Requirement: R\n#### Scenario: S\n- **WHEN** first\n')), /Incomplete scenario/);
  assert.throws(() => parseSpec('fixture', Buffer.from('### Requirement: R\n- **THEN** no scenario\n')), /Multiple or unscoped THEN/);
});

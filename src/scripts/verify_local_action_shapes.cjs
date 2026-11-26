/* Independent JSON Schema validation of a public cfg(test) export. Reuses the
 * installed ESLint Ajv dependency as a development checker; no runtime/dependency change. */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fromLint = createRequire(require.resolve('eslint/package.json'));
const Ajv = fromLint('ajv'), validatorPackage = fromLint('ajv/package.json');
const input = path.resolve(process.argv[2]), output = path.resolve(process.argv[3]); assert.ok(!fs.existsSync(output), 'Fresh evidence file required');
const schemas = JSON.parse(fs.readFileSync(input));
const command = (action_type, overrides = {}) => ({ action_type, target_id: null, x: null, y: null, value: null, thought: 'The public requested results are visibly available', effect_dependency: 'independent', ...overrides });
const cases = [
  ['targetless-select', command('select', { value: 'public item' }), false],
  ['targetless-type', command('type', { value: 'public text' }), false],
  ['targetless-click', command('click'), false],
  ['valid-select-id', command('select', { target_id: 7, value: 'public item' }), 'target'],
  ['valid-type-id', command('type', { target_id: 7, value: 'public text' }), 'target'],
  ['valid-click-id', command('click', { target_id: 7 }), 'target'],
  ['id-and-coordinate-type', command('type', { target_id: 7, x: 20, y: 40, value: 'public text' }), 'target'],
  ['id-and-coordinate-select', command('select', { target_id: 7, x: 20, y: 40, value: 'public item' }), 'target'],
  ['unknown-id', command('click', { target_id: 99 }), false],
  ['zero-id', command('click', { target_id: 0 }), false],
  ['coordinate-click', command('click', { x: 20, y: 40 }), true],
  ['coordinate-type-no-dom-target', command('type', { x: 20, y: 40, value: 'public text' }), false],
  ['coordinate-select-no-dom-target', command('select', { x: 20, y: 40, value: 'public item' }), false],
  ['missing-y', command('click', { x: 20 }), false],
  ['missing-x', command('click', { y: 40 }), false],
  ['negative-coordinate', command('click', { x: -1, y: 40 }), false],
  ['empty-type', command('type', { target_id: 7, value: '' }), false],
  ['empty-select', command('select', { target_id: 7, value: '' }), false],
  ['valid-key', command('key', { value: 'Enter' }), true],
  ['empty-key', command('key', { value: '' }), false],
  ['valid-navigation-shape', command('navigate', { value: 'https://example.test/public' }), true],
  ['empty-navigation', command('navigate'), false],
  ['valid-visual-query', command('visual_ground', { value: 'Find the public result' }), true],
  ['empty-visual-query', command('visual_ground', { value: '' }), false],
  ['wait', command('wait'), true], ['scroll', command('scroll', { value: '400' }), true], ['back', command('back'), true],
  ['finish', command('finish', { value: 'Current public result' }), true],
  ['short-finish', command('finish', { value: 'ab' }), false],
  ['two-unicode-finish', command('finish', { value: '🦜🦜' }), false],
  ['three-unicode-finish', command('finish', { value: '🦜🦜🦜' }), true],
  ['targeted-finish', command('finish', { target_id: 7, value: 'Current public result' }), false],
  ['coordinate-finish', command('finish', { x: 20, y: 40, value: 'Current public result' }), false],
  ['help-proposal', command('request_help', { value: 'Choose the requested preference' }), true],
  ['empty-help', command('request_help'), false],
  ['overlong-help', command('request_help', { value: 'x'.repeat(401) }), false],
  ['targeted-help', command('request_help', { target_id: 7, value: 'Choose the requested preference' }), false],
  ['empty-thought', command('wait', { thought: '' }), false],
  ['missing-property', { action_type: 'wait' }, false],
  ['unknown-property', command('wait', { hidden_command: 'invented' }), false],
  ['native-shape', command('native_tool', { value: '{"tool":"zoom_reset"}' }), 'native'],
  ['native-empty', command('native_tool'), false],
];
const report = { validator: { name: 'Ajv from installed ESLint', version: validatorPackage.version }, inputSha256: crypto.createHash('sha256').update(fs.readFileSync(input)).digest('hex'), schemaOrModelAuthority: false, cases: [] };
for (const [name, schema] of Object.entries(schemas)) {
  const ajv = new Ajv({ allErrors: true }); assert.ok(ajv.validateSchema(schema), `${name} schema invalid`); const validate = ajv.compile(schema);
  for (const [id, value, criterion] of cases) {
    const expected = criterion === 'target' ? name !== 'noTargets' : criterion === 'native' ? name === 'native' : criterion;
    const actual = validate(value); report.cases.push({ schema: name, id, expected, actual, passed: actual === expected });
    assert.equal(actual, expected, `${name}/${id}: ${ajv.errorsText(validate.errors)}`);
  }
}
report.passed = report.cases.every(row => row.passed); fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ passed: report.passed, checks: report.cases.length, validatorVersion: validatorPackage.version, grantsPermission: false }));

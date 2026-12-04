// Validates planning coverage only. Passing this command is never acceptance.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../openspec/changes/complete-agent-architecture');
const digest = data => crypto.createHash('sha256').update(data).digest('hex');

function parseSpec(capability, file) {
  const result = [];
  let requirement;
  let scenario;
  for (const line of file.toString('utf8').split('\n')) {
    if (line.startsWith('### Requirement: ')) { requirement = line.slice(17); scenario = undefined; }
    if (line.startsWith('#### Scenario: ')) {
      scenario = { capability, requirement, scenario: line.slice(15), specSha256: digest(file) };
      result.push(scenario);
    }
    if (line.startsWith('- **WHEN** ')) {
      assert(scenario && scenario.trigger === undefined, `Multiple or unscoped WHEN clauses in ${capability}`);
      scenario.trigger = line.slice(11);
    }
    if (line.startsWith('- **THEN** ')) {
      assert(scenario && scenario.trigger !== undefined && scenario.groundTruth === undefined, `Multiple or unscoped THEN clauses in ${capability}`);
      scenario.groundTruth = line.slice(11);
    }
  }
  for (const row of result) assert(row.requirement && row.trigger && row.groundTruth, `Incomplete scenario in ${capability}`);
  return result;
}

function verify(matrixPath = path.join(root, 'acceptance-matrix.json')) {
  const matrix = JSON.parse(fs.readFileSync(matrixPath, 'utf8'));
  const baseline = JSON.parse(fs.readFileSync(path.join(root, 'baseline-inventory.json'), 'utf8'));
  const tasks = new Set([...fs.readFileSync(path.join(root, 'tasks.md'), 'utf8').matchAll(/^- \[[ x]\] (\d+\.\d+) /gm)].map(match => match[1]));
  const normative = new Map();
  for (const capability of fs.readdirSync(path.join(root, 'specs'))) {
    const file = fs.readFileSync(path.join(root, 'specs', capability, 'spec.md'));
    for (const scenario of parseSpec(capability, file)) {
      const key = JSON.stringify([capability, scenario.requirement, scenario.scenario]);
      assert(!normative.has(key), `Duplicate normative scenario in ${capability}`);
      normative.set(key, scenario);
    }
  }
  const seen = new Set();
  const ids = new Set();
  const fixtures = new Set();
  for (const scenario of matrix.scenarios) {
    const key = JSON.stringify([scenario.capability, scenario.requirement, scenario.scenario]);
    assert(!seen.has(key) && !ids.has(scenario.id), `Duplicate scenario: ${scenario.id}`);
    seen.add(key); ids.add(scenario.id);
    const spec = normative.get(key);
    assert(spec, `Scenario absent from specs: ${scenario.id}`);
    for (const field of ['trigger', 'groundTruth', 'specSha256']) assert.equal(scenario[field], spec[field], `Stale ${field}: ${scenario.id}`);
    assert(scenario.taskRefs.length && scenario.taskRefs.every(task => tasks.has(task)), `Invalid task owner: ${scenario.id}`);
    assert(scenario.configurations.length && scenario.configurations.every(configuration => matrix.configurationDefinitions[configuration]), `Undefined configuration: ${scenario.id}`);
    assert(scenario.minimumIndependentRealRuns >= 3, `Insufficient independent runs: ${scenario.id}`);
    assert(scenario.passCriteria.allGroundTruthClausesRequired && scenario.passCriteria.syntheticCannotSatisfyRealConfiguration, `Weakened proof: ${scenario.id}`);
    assert.deepEqual(scenario.passCriteria.forbiddenFailures, matrix.failureCriteria);
    assert(scenario.fixture && !fixtures.has(scenario.fixture), `Missing/duplicate fixture: ${scenario.id}`);
    fixtures.add(scenario.fixture);
  }
  assert.equal(seen.size, normative.size, 'Missing normative scenarios');
  const frozen = digest(JSON.stringify(matrix.scenarios.map(scenario => [scenario.id, scenario.requirement, scenario.scenario, scenario.groundTruth])));
  assert.equal(frozen, matrix.freeze.groundTruthSha256, 'Frozen ground truth changed');
  const sourceIds = new Set(baseline.items.map(item => `${item.source}:${item.task}`));
  assert.equal(matrix.sourceCoverage.length, sourceIds.size, 'Source coverage size differs from baseline');
  const covered = new Set();
  for (const source of matrix.sourceCoverage) {
    assert(sourceIds.has(source.source) && !covered.has(source.source), `Unknown/duplicate source: ${source.source}`);
    covered.add(source.source);
    const item = baseline.items.find(item => `${item.source}:${item.task}` === source.source);
    assert.deepEqual(source.consolidatedTasks, item.consolidatedTasks, `Source tasks changed: ${source.source}`);
    assert(source.scenarioRefs.length, `Source without scenarios: ${source.source}`);
    for (const id of source.scenarioRefs) {
      const scenario = matrix.scenarios.find(scenario => scenario.id === id);
      assert(scenario && scenario.sourceTaskRefs.includes(source.source) && scenario.taskRefs.some(task => source.consolidatedTasks.includes(task)), `Broken source link: ${source.source}/${id}`);
    }
  }
  return { scenarios: seen.size, sourceTasks: covered.size, acceptance: 'not-attested' };
}

if (require.main === module) {
  try { console.log(JSON.stringify(verify(process.argv[2]))); }
  catch (error) { console.error(`Invalid acceptance planning matrix: ${error.message}`); process.exitCode = 1; }
}
module.exports = { verify, parseSpec };

// Verifies audit freshness/traceability. Does not establish behavior or release acceptance.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const ts = require('typescript');
const { verify: verifyMatrix } = require('./verify_agent_acceptance_matrix.cjs');
const repo = path.resolve(__dirname, '../..');
const change = path.join(repo, 'openspec/changes/complete-agent-architecture');
const baselineRevision = 'e31235504eb43401a28362366a369c2b3565b508';
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.join(repo, file));
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function retiredConsumers(files, retiredPaths) {
  const retired = new Set(retiredPaths.map(file => path.resolve(repo, file)));
  const found = [];
  for (const file of files) {
    const ast = ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest, true);
    function visit(node) {
      let literal;
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) literal = node.moduleSpecifier.text;
      if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0]) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) literal = node.arguments[0].text;
      if (literal) {
        const aliased = literal.match(/^@(core|agents|ai|ui)\/(.+)$/);
        const base = aliased ? path.join(repo, 'src', aliased[1], aliased[2]) : literal.startsWith('.') ? path.resolve(repo, path.dirname(file.path), literal) : literal.startsWith('/') ? literal : undefined;
        if (base) {
          const bare = base.replace(/\.(?:[cm]?js|tsx?)$/, '');
          const candidates = [base, ...['.ts', '.tsx', '.js', '.cjs', '/index.ts'].map(extension => bare + extension)];
          if (candidates.some(candidate => retired.has(candidate))) found.push({ path: file.path, module: literal });
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
  }
  return found;
}

function sourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(file);
    return /\.(?:tsx?|[cm]?js)$/.test(file) ? [{ path: path.relative(repo, file), content: fs.readFileSync(file, 'utf8') }] : [];
  });
}

// This check is deliberately narrower than verifyAudit: it reconciles planning
// links only and cannot attest stale source snapshots, evidence or behavior.
function verifyAuditPlanningLinks(audit, matrix) {
  const seen = new Set();
  assert.equal(audit.items.length, matrix.sourceCoverage.length, 'Source coverage size differs from audit');
  for (const item of audit.items) {
    assert(!seen.has(item.source), `Duplicate audit source: ${item.source}`);
    seen.add(item.source);
    const matches = matrix.sourceCoverage.filter(row => row.source === item.source);
    assert.equal(matches.length, 1, `Missing or duplicate source coverage: ${item.source}`);
    assert.deepEqual(item.consolidatedTasks, matches[0].consolidatedTasks, `Source task mapping changed: ${item.source}`);
    assert.deepEqual(item.scenarioRefs, matches[0].scenarioRefs, `Source scenario mapping changed: ${item.source}`);
    const requirements = [];
    for (const id of item.scenarioRefs) {
      const scenario = matrix.scenarios.find(row => row.id === id);
      assert(scenario && scenario.sourceTaskRefs.includes(item.source), `Scenario without source: ${item.source}/${id}`);
      const requirement = { capability: scenario.capability, requirement: scenario.requirement };
      if (!requirements.some(row => row.capability === requirement.capability && row.requirement === requirement.requirement)) requirements.push(requirement);
    }
    assert.deepEqual(item.requirements, requirements, `Requirement mapping changed: ${item.source}`);
  }
  return { sourceCriteria: seen.size, scope: 'planning-links-only', acceptance: 'not-attested' };
}

function verifyAudit(input = path.join(change, 'baseline-audit.json')) {
  const audit = typeof input === 'string' ? json(input) : input;
  assert.equal(audit.baselineRevision, baselineRevision, 'Wrong baseline revision');
  assert.equal(audit.acceptance, 'not-attested', 'Audit cannot grant acceptance');
  const initial = json(path.join(change, 'baseline-inventory.json'));
  const matrix = json(path.join(change, 'acceptance-matrix.json'));
  assert.equal(audit.initialInventorySha256, digest(read('openspec/changes/complete-agent-architecture/baseline-inventory.json')), 'Initial inventory changed');
  assert.equal(audit.matrixSha256, digest(read('openspec/changes/complete-agent-architecture/acceptance-matrix.json')), 'Planning matrix changed');
  const historical = execFileSync('git', ['show', `${baselineRevision}:openspec/changes/consolidate-agent-architecture/implementation-report.md`], { cwd: repo });
  assert.equal(audit.baselineReportSha256, digest(historical), 'Historical baseline report changed');
  const tasks = new Set([...read('openspec/changes/complete-agent-architecture/tasks.md').toString().matchAll(/^- \[[ x]\] (\d+\.\d+) /gm)].map(match => match[1]));
  const counts = { implemented: 0, partial: 0, unproved: 0 };
  const seen = new Set();
  assert.equal(audit.items.length, initial.items.length, 'Missing source criterion');
  for (const item of audit.items) {
    assert(!seen.has(item.source), `Duplicate source ${item.source}`); seen.add(item.source);
    const origin = initial.items.find(row => `${row.source}:${row.task}` === item.source);
    assert(origin, `Unknown source ${item.source}`);
    assert(['implemented', 'partial', 'unproved'].includes(item.assessment), 'Invalid assessment');
    counts[item.assessment]++;
    assert.equal(item.sourceSha256, digest(read(item.sourceFile)), `Stale original criterion ${item.source}`);
    assert.equal(read(item.sourceFile).toString().split('\n')[item.sourceLine - 1].slice(6), item.originalCriterion, 'Source line/criterion mismatch');
    assert.equal(item.sourceFile, origin.remainingCriteriaSource);
    assert.equal(item.initialInventoryStatus, origin.status, 'Historical classification changed');
    assert.deepEqual(item.consolidatedTasks, origin.consolidatedTasks, 'Owner task mapping changed');
    assert(item.consolidatedTasks.every(task => tasks.has(task)), 'Unknown consolidated task');
    assert(item.owners.length && item.owners.every(owner => owner.component && owner.files.length && owner.files.every(file => fs.existsSync(path.join(repo, file)))), 'Missing owner or source');
    const coverage = matrix.sourceCoverage.find(row => row.source === item.source);
    assert.deepEqual(item.scenarioRefs, coverage.scenarioRefs, 'Source scenario mapping changed');
    const requirements = [];
    for (const id of item.scenarioRefs) {
      const scenario = matrix.scenarios.find(row => row.id === id);
      assert(scenario && scenario.sourceTaskRefs.includes(item.source), 'Scenario without original source');
      const requirement = { capability: scenario.capability, requirement: scenario.requirement };
      if (!requirements.some(row => row.capability === requirement.capability && row.requirement === requirement.requirement)) requirements.push(requirement);
    }
    assert.deepEqual(item.requirements, requirements, 'Requirement mapping changed');
    assert(item.assessmentReason && item.proofScope && item.evidenceRefs.length, 'Missing assessment/evidence/scope');
    for (const id of item.evidenceRefs) assert(audit.evidenceRegistry[id], 'Unknown evidence');
    if (item.assessment === 'implemented') {
      assert.equal(item.missingProof.length, 0, 'Implemented criterion has missing proof');
      const kinds = { behavior: 'current-contract-tests-and-native-fixtures', calibration: 'historical-real-model-calibration', planning: 'planning-coverage' };
      assert(kinds[item.criterionProofKind] && item.evidenceRefs.includes(item.criterionProofRef) && audit.evidenceRegistry[item.criterionProofRef]?.kind === kinds[item.criterionProofKind], 'Implementation with source-only or mismatched evidence');
    } else assert(item.missingProof.length, 'Pending criterion lacks explicit missing proof');
  }
  assert.deepEqual(audit.counts, counts, 'Stale assessment totals');
  for (const [file, hash] of Object.entries(audit.sourceSnapshot)) assert.equal(digest(read(file)), hash, `Source snapshot changed: ${file}`);
  for (const anchor of audit.activePath) {
    assert.equal(digest(read(anchor.path)), anchor.sha256, `Active owner changed: ${anchor.path}`);
    assert(read(anchor.path).toString().split('\n')[anchor.line - 1].includes(anchor.anchor), 'Active anchor changed');
    assert(anchor.finding && anchor.stage, 'Missing active-path assessment');
  }
  const trackedEvidencePaths = new Set(execFileSync('git', ['ls-files', '-z', '--', 'docs/evidence'], {
    cwd: repo,
    maxBuffer: 64 * 1024 * 1024,
  }).toString('utf8').split('\0').filter(Boolean));
  const unavailableEvidencePaths = new Set();
  for (const entry of Object.values(audit.evidenceRegistry)) {
    assert(entry.kind && entry.scope && entry.paths.length, 'Unscoped evidence');
    for (const file of entry.paths) {
      if (file.startsWith('docs/evidence/') && !trackedEvidencePaths.has(file)) {
        unavailableEvidencePaths.add(file);
        continue;
      }
      assert.equal(digest(read(file)), entry.sourceSha256[file], `Evidence changed: ${file}`);
    }
  }
  const deleted = execFileSync('git', ['diff-tree', '--no-commit-id', '--name-status', '-r', baselineRevision], { cwd: repo, encoding: 'utf8' }).split('\n').filter(line => line.startsWith('D\tsrc/') && /\.(?:tsx?|[cm]?js)$/.test(line)).map(line => line.slice(2));
  assert.deepEqual(audit.retiredPaths, deleted, 'Baseline retirement inventory changed');
  for (const file of audit.retiredPaths) assert(!fs.existsSync(path.join(repo, file)), `Retired source restored: ${file}`);
  assert.deepEqual(retiredConsumers(sourceFiles(path.join(repo, 'src')), audit.retiredPaths), [], 'Retired source still consumed');
  verifyMatrix();
  return { originalCriteria: seen.size, classifications: counts, activeStages: audit.activePath.length, sourceFiles: Object.keys(audit.sourceSnapshot).length, unavailableEvidencePaths: unavailableEvidencePaths.size, acceptance: 'not-attested' };
}
if (require.main === module) {
  try { console.log(JSON.stringify(verifyAudit(process.argv[2]))); }
  catch (error) { console.error(`Invalid baseline audit: ${error.message}`); process.exitCode = 1; }
}
module.exports = { verifyAudit, verifyAuditPlanningLinks, retiredConsumers };

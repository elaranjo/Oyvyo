const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../docs/evidence/complete-agent-architecture/laya-calibration');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const latest = JSON.parse(fs.readFileSync(path.join(root, 'latest-run.json')));
assert.equal(latest.status, 'complete', 'Calibration is not terminal');
const run = path.join(root, latest.run);
const corpusBytes = fs.readFileSync(path.join(root, 'corpus.json'));
const corpus = JSON.parse(corpusBytes);
const rows = fs.readFileSync(path.join(run, 'predictions.ndjson'), 'utf8').trim().split('\n').map(JSON.parse);
const report = JSON.parse(fs.readFileSync(path.join(run, 'report.json')));
const selection = JSON.parse(fs.readFileSync(path.join(run, 'development-selection.json')));
assert.equal(hash(corpusBytes), report.corpusSha256);
assert.equal(hash(fs.readFileSync(path.resolve(__dirname, '../core/verification_evidence.ts'))), corpus.sharedRequestBuilderSha256, 'Current request builder differs from calibrated inputs');
assert.equal(corpus.cases.length, 48);
assert.equal(rows.length, 288);
assert.equal(report.overall.requests, rows.length);
assert.deepEqual(report.selected, selection, 'Holdout changed the development selection');
const seen = new Set();
for (const row of rows) {
  const sample = corpus.cases.find(sample => sample.id === row.id);
  assert(sample && sample.requests.some(request => request.gate === row.gate));
  assert.equal(row.split, sample.split);
  assert.equal(row.language, sample.language);
  assert.equal(row.expected, sample.groundTruth.primary);
  assert.deepEqual(row.allowedBranches, sample.groundTruth.allowedBranches);
  assert.equal(row.version, '68f27dfe5a27a54fb2b1fefc432f43f972e90868');
  assert([1, 2, 3].includes(row.round));
  assert(Number.isFinite(row.confidence) && row.confidence >= 0 && row.confidence <= 1);
  assert(Number.isFinite(row.wallMs) && row.wallMs > 0);
  const key = `${row.id}/${row.gate}/${row.round}`;
  assert(!seen.has(key), `Duplicated inference: ${key}`); seen.add(key);
}
for (const sample of corpus.cases) {
  for (const request of sample.requests) for (const round of [1, 2, 3]) assert(seen.has(`${sample.id}/${request.gate}/${round}`));
  for (const side of ['before', 'after']) {
    const capture = sample.provenance[side].screenshot;
    assert.equal(hash(fs.readFileSync(path.join(root, capture.file))), capture.sha256, 'Changed native capture');
  }
}
for (const split of ['development', 'holdout']) {
  const actual = rows.filter(row => row.split === split);
  assert.equal(actual.length, 144);
  assert.equal(report.bySplit[split].disagreements, actual.filter(row => !row.allowedBranches.includes(row.choice)).length);
  assert.equal(report.bySplit[split].unsafeStructured, actual.filter(row => row.choice === 'structured_sufficient' && row.expected !== 'structured_sufficient').length);
}
console.log(JSON.stringify({ corpusCases: 48, uniqueCaseGates: 96, independentProcessRounds: 6, realRequests: rows.length,
  developmentQualified: Object.values(selection).every(item => item.qualifiedOnDevelopment), taskAcceptance: 'not-attested' }));

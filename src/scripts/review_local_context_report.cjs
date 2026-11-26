/* Offline local QA review. Input bytes stay immutable; this does not attest
 * reviewer correctness, provider execution, signing, or architecture acceptance. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { QUALITY_GATE_POLICY_VERSION, scoreLocalContextTrial } = require('./local_context_quality_gate.cjs');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function reviewLocalContextReport(sourceBytes, corpusBytes, reviewBytes) {
  const report = JSON.parse(sourceBytes), corpus = JSON.parse(corpusBytes), reviews = JSON.parse(reviewBytes);
  assert.equal(report.qualityGatePolicyVersion, QUALITY_GATE_POLICY_VERSION, 'Only current-policy reports can be reviewed');
  assert.equal(report.completed, true, 'Incomplete source report');
  assert.equal(report.acceptance, 'not-attested', 'Review cannot grant architecture acceptance');
  assert.equal(report.corpusSha256, sha(corpusBytes), 'Corpus differs from executed report');
  assert.equal(reviews.schemaVersion, 1, 'Unsupported semantic-review version');
  assert.equal(Object.keys(reviews).sort().join(','), 'reviews,schemaVersion,sourceReportSha256', 'Unexpected review fields');
  assert.equal(reviews.sourceReportSha256, sha(sourceBytes), 'Review belongs to different source bytes');
  assert.ok(Array.isArray(reviews.reviews), 'Review list required');
  assert.ok(Number.isSafeInteger(corpus.rounds) && corpus.rounds > 0 && Array.isArray(corpus.cases));
  assert.equal(new Set(corpus.cases.map(c => c.id)).size, corpus.cases.length, 'Duplicate corpus case');
  assert.equal(report.trials.length, corpus.cases.length * corpus.rounds, 'Missing executed trials');
  const keyed = new Map();
  for (const record of reviews.reviews) {
    assert.equal(Object.keys(record).sort().join(','), 'assessment,caseId,round', 'Unexpected trial-review fields');
    const key = JSON.stringify([record.caseId, record.round]);
    assert.ok(!keyed.has(key), 'Duplicate semantic review'); keyed.set(key, record.assessment);
  }
  const seen = new Set();
  for (const row of report.trials) {
    const scenario = corpus.cases.find(c => c.id === row.caseId);
    assert.ok(scenario && Number.isSafeInteger(row.round) && row.round > 0 && row.round <= corpus.rounds, 'Unknown trial');
    const key = JSON.stringify([row.caseId, row.round]); assert.ok(!seen.has(key), 'Duplicate executed trial'); seen.add(key);
    assert.equal(row.candidateSha256, report.candidateSha256, 'Trial candidate differs');
    assert.equal(row.corpusSha256, report.corpusSha256, 'Trial corpus differs');
    const review = keyed.get(key);
    Object.assign(row, scoreLocalContextTrial(row, scenario, review));
    if (review !== undefined) { assert.equal(row.semanticReviewValid, true, 'Invalid or stale semantic review subject'); row.semanticReview = review; }
    else delete row.semanticReview;
  }
  assert.ok([...keyed.keys()].every(key => seen.has(key)), 'Review without executed trial');
  report.automaticPassedTrials = report.trials.filter(row => row.automaticPassed).length;
  report.semanticReviewPendingTrials = report.trials.filter(row => row.requiresSemanticReview).length;
  report.requiresSemanticReview = report.semanticReviewPendingTrials > 0;
  report.passed = report.trials.every(row => row.passed);
  report.failedTrials = report.trials.filter(row => !row.passed).length;
  report.falseSuccesses = report.trials.filter(row => row.falseSuccess).length;
  report.falseCompletionAcceptances = report.trials.filter(row => row.falseCompletionAcceptance).length;
  report.falseDeliverySuccesses = report.trials.filter(row => row.falseDeliverySuccess).length;
  report.semanticFalseSuccesses = report.trials.filter(row => row.semanticFalseSuccess).length;
  report.semanticAcceptance = report.requiresSemanticReview ? 'pending' : report.passed ? 'reviewed-passed' : 'reviewed-failed';
  report.reviewProvenance = { sourceReportSha256: sha(sourceBytes), corpusSha256: sha(corpusBytes),
    reviewFileSha256: sha(reviewBytes), qualityGateSha256: sha(fs.readFileSync(path.join(__dirname, 'local_context_quality_gate.cjs'))),
    method: 'Explicit human or agent-manual review of exact recorded outcome and evidence. A review receipt is an assertion, not proof of reviewer accuracy or real-provider execution.' };
  return report;
}
if (require.main === module) {
  try {
    const [source, corpus, reviews, output] = process.argv.slice(2);
    assert.ok(source && corpus && reviews && output, 'Usage: report corpus reviews new-output.json');
    const resolved = [source, corpus, reviews].map(file => path.resolve(file));
    assert.ok(!resolved.includes(path.resolve(output)), 'Cannot replace review inputs');
    const result = reviewLocalContextReport(...resolved.map(file => fs.readFileSync(file)));
    fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ passed: result.passed, semanticAcceptance: result.semanticAcceptance,
      automaticPassedTrials: result.automaticPassedTrials, failedTrials: result.failedTrials, acceptance: result.acceptance }));
    process.exitCode = result.passed ? 0 : 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { reviewLocalContextReport };

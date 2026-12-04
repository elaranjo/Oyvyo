const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildReport, hashFile } = require('./agent_real_evaluation_report.cjs');

const plan = {
  schemaVersion: 1, kind: 'agent-external-real-evaluation-plan', planningOnly: true, noProviderCallsMade: true,
  provider: 'openai', model: 'gpt-5-mini', processing: 'remote', candidateRevision: 'rev-1', candidateFrozen: true,
  candidateHashes: { platform: 'darwin-arm64', appAsarSha256: 'a'.repeat(64), sidecarSha256: 'b'.repeat(64), signed: false },
  source: { acceptanceMatrixSha256: '1'.repeat(64), fixtureRegistrySha256: '2'.repeat(64), candidateManifestSha256: '3'.repeat(64),
    groundTruthSha256: '4'.repeat(64), protocolGeneratorSha256: '5'.repeat(64), matrixVerifierSha256: '6'.repeat(64) },
  independenceProtocol: { minimumRunsPerScenario: 3, freshProfilePerRun: true, freshAppProcessPerRun: true,
    noFixtureModelResponses: true, syntheticPagesOnly: true, screenshotsSyntheticAndProfileConsentRequired: true,
    recordActualProviderModelEndpointClassAndCandidateHashes: true, countObservedDeliveryAndGroundTruthOnly: true,
    failureCriteria: ['false_success','premature_help','unauthorized_action','cross_profile_leak','unbounded_repetition','secret_exposure'] },
  summary: { scenarioCount: 1, requiredRunCount: 3, runnableScenarioCount: 1, blockedFixtureScenarioCount: 0,
    candidateFrozen: true, planStatus: 'ready' },
  scenarios: [{ id: 'agent-loop-runtime:02', fixture: 'acceptance/agent-loop-runtime-02', fixtureStatus: 'implemented',
    fixtureReady: true, fixtureBlocker: null, fixtureSources: [{ path: 'src/tests/fixture.test.cjs', sha256: '7'.repeat(64) }],
    testCommand: 'node --test src/tests/fixture.test.cjs', requiredIndependentRuns: 3, requirement: 'agent response',
    scenario: 'answer a page question', trigger: 'ask from a loaded page', groundTruth: 'fixture fact is preserved',
    forbiddenFailures: ['false_success','premature_help','unauthorized_action','cross_profile_leak','unbounded_repetition','secret_exposure'],
    runIds: ['run-1','run-2','run-3'] }], runSlots: [1,2,3].map(runIndex => ({
      runId: `run-${runIndex}`, scenarioId: 'agent-loop-runtime:02', runIndex, fixture: 'acceptance/agent-loop-runtime-02',
      fixtureStatus: 'implemented', state: 'pending' })),
};
const planHash = value => crypto.createHash('sha256').update(`${JSON.stringify(value, null, 2)}\n`).digest('hex');
const input = (planValue = plan) => ({ schemaVersion: 1, evaluationPlanSha256: planHash(planValue), provider: 'openai', model: 'gpt-5-mini', endpointClass: 'fixed_remote',
  candidateRevision: 'rev-1', candidateHashes: plan.candidateHashes, hardwareFingerprint: 'c'.repeat(64),
  configurationFingerprint: 'd'.repeat(64), runs: ['run-1','run-2','run-3'].map((runId, index) => ({
    runId, scenarioId: 'agent-loop-runtime:02', runIndex: index + 1, fixtureRevision: 'f'.repeat(64),
    processIdentity: `process-${index}`, profileIdentity: `profile-${index}`, freshProcess: true, freshProfile: true,
    providerVerified: true, syntheticPage: true, verdict: 'pass', verdictSource: 'independent_review',
    forbiddenFailures: { falseSuccess: false, prematureHelp: false, unauthorizedAction: false,
      crossProfileLeak: false, unboundedRepetition: false, secretExposure: false },
    firstFeedbackMs: 400 + index, correctDeliveryMs: 900 + index, screenshotCaptures: 0,
    screenshotConsent: false, screenshotsSynthetic: false, evidence: [{ path: `run-${index}.json`, sha256: 'e'.repeat(64) }],
  })) });
function buildFixture(planValue, rows) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-eval-report-'));
  try {
    for (const [index, run] of rows.runs.entries()) for (const item of run.evidence) {
      const bytes = Buffer.from(`synthetic-evidence-${index}`);
      fs.writeFileSync(path.join(root, item.path), bytes);
      item.sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    }
    return buildReport(planValue, rows, { evidenceRoot: root });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

test('summarizes only complete independent runs with verified delivery', () => {
  const report = buildFixture(plan, input());
  assert.equal(report.acceptance, 'passed');
  assert.equal(report.scenarios[0].status, 'passed');
  assert.equal(report.scenarios[0].correctDelivery.samples, 3);
  assert.match(report.scenarios[0].runs[0].evidence[0].sha256, /^[a-f0-9]{64}$/);
});

test('keeps missing runs pending instead of treating a partial sample as accepted', () => {
  const rows = input(); rows.runs.pop();
  const report = buildFixture(plan, rows);
  assert.equal(report.acceptance, 'not-attested');
  assert.equal(report.scenarios[0].status, 'pending');
  assert.equal(report.scenarios[0].runs[2].verdict, 'not_run');
});

test('reports every scenario pending when no fixture is currently runnable', () => {
  const blockedPlan = structuredClone(plan);
  blockedPlan.scenarios[0].fixtureStatus = 'planned-not-implemented';
  blockedPlan.scenarios[0].fixtureReady = false;
  blockedPlan.scenarios[0].fixtureBlocker = 'matrix_fixture_not_implemented';
  delete blockedPlan.scenarios[0].fixtureSources;
  delete blockedPlan.scenarios[0].testCommand;
  blockedPlan.runSlots = blockedPlan.runSlots.map(slot => ({ ...slot, fixtureStatus: 'planned-not-implemented', state: 'blocked_fixture_not_qualified' }));
  blockedPlan.summary.runnableScenarioCount = 0;
  blockedPlan.summary.blockedFixtureScenarioCount = 1;
  blockedPlan.summary.planStatus = 'blocked_on_fixture_qualification';
  const report = buildFixture(blockedPlan, { ...input(blockedPlan), runs: [] });
  assert.equal(report.acceptance, 'not-attested');
  assert.equal(report.pendingScenarioCount, 1);
  assert.equal(report.scenarios[0].runs[0].verdict, 'not_run');
});

test('rejects a frozen plan whose scenario run list diverges from its slots', () => {
  const inconsistent = structuredClone(plan);
  inconsistent.scenarios[0].runIds.pop();
  assert.throws(() => buildFixture(inconsistent, input(inconsistent)), /evaluation_plan_scenario_contract_invalid/);
});

test('rejects a self-rehashed plan with weakened independence rules or invalid source hashes', () => {
  const weakProtocol = structuredClone(plan);
  weakProtocol.independenceProtocol.minimumRunsPerScenario = 1;
  assert.throws(() => buildFixture(weakProtocol, input(weakProtocol)), /evaluation_plan_invalid_or_candidate_unfrozen/);

  const invalidSources = structuredClone(plan);
  invalidSources.source.acceptanceMatrixSha256 = 'not-a-hash';
  assert.throws(() => buildFixture(invalidSources, input(invalidSources)), /evaluation_plan_invalid_or_candidate_unfrozen/);
});

test('rejects tool-only success, forbidden failures, non-independent profiles, and unauthorized screenshots', () => {
  const rows = input(); rows.runs[0].correctDeliveryMs = null;
  assert.throws(() => buildFixture(plan, rows), /lacks_delivery/);
  const forbiddenRows = input(); forbiddenRows.runs[1].forbiddenFailures.secretExposure = true;
  forbiddenRows.runs[1].verdict = 'fail'; forbiddenRows.runs[1].correctDeliveryMs = null;
  const failed = buildFixture(plan, forbiddenRows);
  assert.equal(failed.acceptance, 'failed');
  const duplicated = input(); duplicated.runs[1].profileIdentity = duplicated.runs[0].profileIdentity;
  assert.throws(() => buildFixture(plan, duplicated), /not_independent/);
  const screenshot = input(); screenshot.runs[0].screenshotCaptures = 1;
  assert.throws(() => buildFixture(plan, screenshot), /screenshot_policy/);
});

test('rejects runs outside pending plan slots and evidence from a different package', () => {
  const blockedPlan = structuredClone(plan); blockedPlan.runSlots[0].state = 'blocked_fixture_not_qualified';
  assert.throws(() => buildFixture(blockedPlan, input(blockedPlan)), /evaluation_plan_slot_contract_invalid/);
  const otherCandidate = input(); otherCandidate.candidateHashes = { ...otherCandidate.candidateHashes, appAsarSha256: 'f'.repeat(64) };
  assert.throws(() => buildFixture(plan, otherCandidate), /evidence_identity_invalid/);
  const unknown = input(); unknown.runs[0].scenarioId = 'unknown:scenario';
  assert.throws(() => buildFixture(plan, unknown), /run_contract_invalid/);
  const rawPrompt = input(); rawPrompt.runs[0].prompt = 'private page content';
  assert.throws(() => buildFixture(plan, rawPrompt), /run_invalid_or_duplicate/);
  const stalePlanHash = input(); stalePlanHash.evaluationPlanSha256 = '0'.repeat(64);
  assert.throws(() => buildFixture(plan, stalePlanHash), /evidence_identity_invalid/);
});

test('rejects evidence that is missing or no longer matches its recorded hash', () => {
  const rows = input();
  const missingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-eval-missing-'));
  assert.throws(() => buildReport(plan, rows, { evidenceRoot: missingRoot }), /artifact_missing/);
  fs.rmSync(missingRoot, { recursive: true, force: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-eval-evidence-'));
  try {
    fs.writeFileSync(path.join(root, 'run-0.json'), 'changed');
    assert.throws(() => buildReport(plan, rows, { evidenceRoot: root }), /artifact_mismatch/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('hashes large screenshot evidence in bounded chunks', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-eval-large-evidence-'));
  try {
    const bytes = Buffer.alloc(3 * 1024 * 1024 + 29, 0x4a);
    const file = path.join(root, 'synthetic-frame.png');
    fs.writeFileSync(file, bytes);
    assert.equal(hashFile(file), crypto.createHash('sha256').update(bytes).digest('hex'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

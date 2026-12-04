#!/usr/bin/env node
// Freeze the external-provider evaluation scope from the acceptance matrix.
// This creates a planning artifact only: it never starts the app or calls a provider.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { verify: verifyAcceptanceMatrix } = require('./verify_agent_acceptance_matrix.cjs');

const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).sort().join('|') === [...fields].sort().join('|');
function assertBytesMatch(value, bytes, code) {
  if (!Buffer.isBuffer(bytes)) throw new Error(code);
  let parsed;
  try { parsed = JSON.parse(bytes.toString('utf8')); }
  catch { throw new Error(code); }
  if (!isDeepStrictEqual(parsed, value)) throw new Error(code);
}

function validateFixtureRegistry(registry) {
  if (!exact(registry, ['schemaVersion', 'fixtures']) || registry.schemaVersion !== 1 || !Array.isArray(registry.fixtures)) {
    throw new Error('evaluation_fixture_registry_invalid');
  }
  const ids = new Set();
  for (const entry of registry.fixtures) {
    if (!exact(entry, ['scenarioId', 'fixture', 'sources', 'testCommand']) ||
        typeof entry.scenarioId !== 'string' || ids.has(entry.scenarioId) || typeof entry.fixture !== 'string' ||
        !Array.isArray(entry.sources) || entry.sources.length === 0 || typeof entry.testCommand !== 'string' || !entry.testCommand.trim()) {
      throw new Error('evaluation_fixture_registration_invalid');
    }
    ids.add(entry.scenarioId);
    const seenPaths = new Set();
    for (const source of entry.sources) {
      if (!exact(source, ['path', 'sha256']) || typeof source.path !== 'string' || path.isAbsolute(source.path) ||
          source.path.split(/[\\/]/).includes('..') || seenPaths.has(source.path) || !/^[a-f0-9]{64}$/.test(source.sha256 || '')) {
        throw new Error('evaluation_fixture_registration_invalid');
      }
      seenPaths.add(source.path);
      const file = path.resolve(__dirname, '../..', source.path);
      if (!file.startsWith(`${path.resolve(__dirname, '../..')}${path.sep}`) || !fs.existsSync(file) ||
          !fs.statSync(file).isFile() || digest(fs.readFileSync(file)) !== source.sha256) {
        throw new Error('evaluation_fixture_source_mismatch');
      }
    }
  }
  return new Map(registry.fixtures.map(entry => [entry.scenarioId, entry]));
}

function validateCandidate(candidate) {
  if (candidate == null) return null;
  if (!exact(candidate, ['revision', 'platform', 'appAsarSha256', 'sidecarSha256', 'signed']) ||
      typeof candidate.revision !== 'string' || !candidate.revision.trim() ||
      !['darwin-arm64', 'win32-x64', 'linux-x64'].includes(candidate.platform) ||
      !/^[a-f0-9]{64}$/.test(candidate.appAsarSha256 || '') ||
      !/^[a-f0-9]{64}$/.test(candidate.sidecarSha256 || '') || typeof candidate.signed !== 'boolean') {
    throw new Error('evaluation_candidate_freeze_invalid');
  }
  return candidate;
}

function createProtocol(matrix, matrixBytes, fixtureRegistry = { schemaVersion: 1, fixtures: [] }, fixtureRegistryBytes = Buffer.from(JSON.stringify(fixtureRegistry)), candidateInput = null, candidateBytes = null) {
  assertBytesMatch(matrix, matrixBytes, 'evaluation_matrix_source_mismatch');
  assertBytesMatch(fixtureRegistry, fixtureRegistryBytes, 'evaluation_fixture_registry_source_mismatch');
  if ((candidateInput === null) !== (candidateBytes === null)) throw new Error('evaluation_candidate_source_mismatch');
  if (candidateInput !== null) assertBytesMatch(candidateInput, candidateBytes, 'evaluation_candidate_source_mismatch');
  if (!exact(matrix?.configurationDefinitions?.['external-real'], ['kind', 'provider', 'model', 'processing', 'minimumIndependentRuns', 'proof']) ||
      matrix.configurationDefinitions['external-real'].kind !== 'real' ||
      matrix.configurationDefinitions['external-real'].provider !== 'openai' ||
      matrix.configurationDefinitions['external-real'].model !== 'gpt-5-mini' ||
      matrix.configurationDefinitions['external-real'].processing !== 'remote' ||
      !Array.isArray(matrix.scenarios) || !Array.isArray(matrix.failureCriteria) || matrix.failureCriteria.length === 0 ||
      !matrix.freeze || !/^[a-f0-9]{64}$/.test(matrix.freeze.groundTruthSha256 || '')) {
    throw new Error('evaluation_matrix_invalid');
  }

  const selected = matrix.scenarios.filter(row => row.configurations?.includes('external-real'));
  if (selected.length === 0) throw new Error('external_real_scenarios_missing');
  const fixtureEntries = validateFixtureRegistry(fixtureRegistry);
  const candidate = validateCandidate(candidateInput);
  const candidateFrozen = candidate !== null;
  const selectedIds = new Set(selected.map(row => row.id));
  if ([...fixtureEntries.keys()].some(id => !selectedIds.has(id))) throw new Error('evaluation_fixture_not_in_external_real_scope');
  const groundTruthSha256 = digest(JSON.stringify(matrix.scenarios.map(row => [row.id, row.requirement, row.scenario, row.groundTruth])));
  if (groundTruthSha256 !== matrix.freeze.groundTruthSha256) throw new Error('evaluation_ground_truth_freeze_mismatch');
  const ids = new Set();
  const runIds = new Set();
  const runSlots = [];
  const scenarios = selected.map(row => {
    if (typeof row.id !== 'string' || ids.has(row.id) || typeof row.fixture !== 'string' ||
        typeof row.fixtureStatus !== 'string' || !Number.isSafeInteger(row.minimumIndependentRealRuns) ||
        row.minimumIndependentRealRuns < 3 || !row.passCriteria?.allGroundTruthClausesRequired ||
        row.passCriteria.syntheticCannotSatisfyRealConfiguration !== true ||
        !Array.isArray(row.passCriteria.forbiddenFailures) ||
        JSON.stringify(row.passCriteria.forbiddenFailures) !== JSON.stringify(matrix.failureCriteria)) {
      throw new Error('external_real_scenario_contract_invalid');
    }
    ids.add(row.id);
    const registeredFixture = fixtureEntries.get(row.id);
    if (registeredFixture && registeredFixture.fixture !== row.fixture) throw new Error('evaluation_fixture_matrix_mismatch');
    const fixtureReady = row.fixtureStatus === 'implemented' && registeredFixture !== undefined;
    for (let runIndex = 1; runIndex <= row.minimumIndependentRealRuns; runIndex++) {
      const runId = `${row.id.replace(/[^a-zA-Z0-9_-]/g, '-')}-${String(runIndex).padStart(2, '0')}`;
      if (runIds.has(runId)) throw new Error('evaluation_run_id_collision');
      runIds.add(runId);
      runSlots.push({
        runId,
        scenarioId: row.id,
        runIndex,
        fixture: row.fixture,
        fixtureStatus: row.fixtureStatus,
        state: !fixtureReady ? 'blocked_fixture_not_qualified' : candidateFrozen ? 'pending' : 'blocked_candidate_not_frozen',
      });
    }
    return {
      id: row.id,
      fixture: row.fixture,
      fixtureStatus: row.fixtureStatus,
      fixtureReady,
      fixtureBlocker: fixtureReady ? null : row.fixtureStatus !== 'implemented' ? 'matrix_fixture_not_implemented' : 'qualified_fixture_registration_missing',
      ...(registeredFixture ? { fixtureSources: registeredFixture.sources, testCommand: registeredFixture.testCommand } : {}),
      requiredIndependentRuns: row.minimumIndependentRealRuns,
      requirement: row.requirement,
      scenario: row.scenario,
      trigger: row.trigger,
      groundTruth: row.groundTruth,
      forbiddenFailures: row.passCriteria.forbiddenFailures,
      runIds: runSlots.filter(slot => slot.scenarioId === row.id).map(slot => slot.runId),
    };
  });
  const runnableScenarioCount = scenarios.filter(row => row.fixtureReady).length;
  return {
    schemaVersion: 1,
    kind: 'agent-external-real-evaluation-plan',
    planningOnly: true,
    noProviderCallsMade: true,
    provider: 'openai',
    model: 'gpt-5-mini',
    processing: 'remote',
    candidateHashes: candidate ? {
      platform: candidate.platform,
      appAsarSha256: candidate.appAsarSha256,
      sidecarSha256: candidate.sidecarSha256,
      signed: candidate.signed,
    } : null,
    candidateRevision: candidate?.revision ?? null,
    candidateFrozen,
    source: {
      acceptanceMatrixSha256: digest(matrixBytes),
      fixtureRegistrySha256: digest(fixtureRegistryBytes),
      ...(candidateBytes ? { candidateManifestSha256: digest(candidateBytes) } : {}),
      groundTruthSha256,
      protocolGeneratorSha256: digest(fs.readFileSync(__filename)),
      matrixVerifierSha256: digest(fs.readFileSync(require.resolve('./verify_agent_acceptance_matrix.cjs'))),
    },
    independenceProtocol: {
      minimumRunsPerScenario: 3,
      freshProfilePerRun: true,
      freshAppProcessPerRun: true,
      noFixtureModelResponses: true,
      syntheticPagesOnly: true,
      screenshotsSyntheticAndProfileConsentRequired: true,
      recordActualProviderModelEndpointClassAndCandidateHashes: true,
      countObservedDeliveryAndGroundTruthOnly: true,
      failureCriteria: matrix.failureCriteria,
    },
    summary: {
      scenarioCount: scenarios.length,
      requiredRunCount: runSlots.length,
      runnableScenarioCount,
      blockedFixtureScenarioCount: scenarios.length - runnableScenarioCount,
      candidateFrozen,
      planStatus: runnableScenarioCount !== scenarios.length ? 'blocked_on_fixture_qualification' : !candidateFrozen ? 'blocked_on_candidate_freeze' : 'ready',
    },
    scenarios,
    runSlots,
  };
}

function writeProtocol(matrixPath, outputPath, fixtureRegistryPath = path.resolve(__dirname, '../../docs/performance/agent-evaluation-fixture-registry.json'), candidatePath = null) {
  const verification = verifyAcceptanceMatrix(matrixPath);
  if (verification.acceptance !== 'not-attested') throw new Error('evaluation_matrix_acceptance_state_invalid');
  const matrixBytes = fs.readFileSync(matrixPath);
  const fixtureRegistryBytes = fs.readFileSync(fixtureRegistryPath);
  const candidateBytes = candidatePath ? fs.readFileSync(candidatePath) : null;
  const protocol = createProtocol(JSON.parse(matrixBytes.toString('utf8')), matrixBytes,
    JSON.parse(fixtureRegistryBytes.toString('utf8')), fixtureRegistryBytes,
    candidateBytes ? JSON.parse(candidateBytes.toString('utf8')) : null, candidateBytes);
  const output = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(protocol, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return protocol;
}

if (require.main === module) {
  try {
    const [matrixPath, outputPath, fixtureRegistryPath] = process.argv.slice(2);
    const candidatePath = process.argv[5] || null;
    if (!matrixPath || !outputPath) throw new Error('usage: node agent_real_evaluation_protocol.cjs <acceptance-matrix.json> <new-plan.json> [fixture-registry.json] [candidate-freeze.json]');
    const protocol = writeProtocol(matrixPath, outputPath, fixtureRegistryPath, candidatePath);
    console.log(JSON.stringify(protocol.summary));
  } catch (error) {
    console.error(`External-real evaluation plan not created: ${error instanceof Error ? error.message : 'unknown_error'}`);
    process.exitCode = 1;
  }
}

module.exports = { createProtocol, validateCandidate, writeProtocol };

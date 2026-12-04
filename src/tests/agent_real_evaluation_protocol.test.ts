import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const { createProtocol } = require('../scripts/agent_real_evaluation_protocol.cjs') as {
  createProtocol: (matrix: any, matrixBytes: Buffer, fixtureRegistry?: any, fixtureRegistryBytes?: Buffer,
    candidate?: any, candidateBytes?: Buffer | null) => any;
};
const matrixPath = path.resolve('openspec/changes/complete-agent-architecture/acceptance-matrix.json');
const matrixBytes = fs.readFileSync(matrixPath);
const matrix = JSON.parse(matrixBytes.toString('utf8'));
const bytesFor = (value: unknown) => Buffer.from(JSON.stringify(value));
const refreshGroundTruthHash = (value: any) => {
  value.freeze.groundTruthSha256 = require('node:crypto').createHash('sha256')
    .update(JSON.stringify(value.scenarios.map((row: any) => [row.id, row.requirement, row.scenario, row.groundTruth])))
    .digest('hex');
};

describe('external-real evaluation protocol', () => {
  it('freezes all external-real scenarios into independent run slots without executing them', () => {
    const plan = createProtocol(matrix, matrixBytes);
    const externalScenarios = matrix.scenarios.filter((scenario: any) => scenario.configurations.includes('external-real'));
    expect(plan.planningOnly).toBe(true);
    expect(plan.noProviderCallsMade).toBe(true);
    expect(plan.scenarios).toHaveLength(externalScenarios.length);
    expect(plan.runSlots).toHaveLength(externalScenarios.reduce((sum: number, row: any) => sum + row.minimumIndependentRealRuns, 0));
    expect(plan.runSlots.map((slot: any) => slot.runId).every((id: string, index: number, all: string[]) => all.indexOf(id) === index)).toBe(true);
    expect(plan.summary.runnableScenarioCount).toBe(0); // A status label without a fixture registry entry remains blocked.
  });

  it('rejects a scenario whose run count or forbidden-failure contract was weakened', () => {
    const changed = structuredClone(matrix);
    changed.scenarios.find((row: any) => row.configurations.includes('external-real')).minimumIndependentRealRuns = 2;
    expect(() => createProtocol(changed, bytesFor(changed))).toThrow('external_real_scenario_contract_invalid');

    const changedFailures = structuredClone(matrix);
    changedFailures.scenarios.find((row: any) => row.configurations.includes('external-real')).passCriteria.forbiddenFailures = [];
    expect(() => createProtocol(changedFailures, bytesFor(changedFailures))).toThrow('external_real_scenario_contract_invalid');
  });

  it('rejects ground truth that differs from the frozen matrix hash', () => {
    const changed = structuredClone(matrix);
    changed.scenarios[0].groundTruth += ' Alterado.';
    expect(() => createProtocol(changed, bytesFor(changed))).toThrow('evaluation_ground_truth_freeze_mismatch');
  });

  it('does not qualify a matrix row from status alone without a hashed fixture registration', () => {
    const changed = structuredClone(matrix);
    const row = changed.scenarios.find((candidate: any) => candidate.configurations.includes('external-real'));
    row.fixtureStatus = 'implemented';
    const plan = createProtocol(changed, bytesFor(changed));
    expect(plan.scenarios.find((candidate: any) => candidate.id === row.id)).toMatchObject({
      fixtureReady: false,
      fixtureBlocker: 'qualified_fixture_registration_missing',
    });
  });

  it('qualifies an implemented scenario only when every fixture source matches its hash', () => {
    const changed = structuredClone(matrix);
    const row = changed.scenarios.find((candidate: any) => candidate.configurations.includes('external-real'));
    row.fixtureStatus = 'implemented';
    const sources = ['src/scripts/smoke_packaged_app.cjs', 'src/scripts/real_agent_scenario_assertions.cjs',
      'src/tests/real_agent_scenario_assertions.test.ts', 'src/scripts/real_agent_scenario_assertions.test.cjs'].map(sourcePath => ({
      path: sourcePath,
      sha256: require('node:crypto').createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex'),
    }));
    const registry = { schemaVersion: 1, fixtures: [{ scenarioId: row.id, fixture: row.fixture, sources, testCommand: 'run isolated packaged conversation smoke' }] };
    const plan = createProtocol(changed, bytesFor(changed), registry, Buffer.from(JSON.stringify(registry)));
    expect(plan.summary.runnableScenarioCount).toBe(1);
    expect(plan.scenarios.find((candidate: any) => candidate.id === row.id)).toMatchObject({ fixtureReady: true, fixtureSources: sources });
    expect(plan.scenarios.find((candidate: any) => candidate.id === row.id).fixtureSources)
      .toEqual(expect.arrayContaining([expect.objectContaining({ path: 'src/scripts/real_agent_scenario_assertions.test.cjs' })]));

    registry.fixtures[0].sources[0].sha256 = '0'.repeat(64);
    expect(() => createProtocol(changed, bytesFor(changed), registry, Buffer.from(JSON.stringify(registry)))).toThrow('evaluation_fixture_source_mismatch');
  });

  it('blocks run slots until a candidate revision and both packaged component hashes are frozen', () => {
    const changed = structuredClone(matrix);
    const row = changed.scenarios.find((candidate: any) => candidate.configurations.includes('external-real'));
    row.fixtureStatus = 'implemented';
    const sources = ['src/scripts/smoke_packaged_app.cjs', 'src/scripts/real_agent_scenario_assertions.cjs',
      'src/tests/real_agent_scenario_assertions.test.ts', 'src/scripts/real_agent_scenario_assertions.test.cjs'].map(sourcePath => ({
      path: sourcePath,
      sha256: require('node:crypto').createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex'),
    }));
    const registry = { schemaVersion: 1, fixtures: [{ scenarioId: row.id, fixture: row.fixture, sources, testCommand: 'run isolated packaged conversation smoke' }] };
    const registryBytes = Buffer.from(JSON.stringify(registry));
    const unpinned = createProtocol(changed, bytesFor(changed), registry, registryBytes);
    expect(unpinned.runSlots[0].state).toBe('blocked_candidate_not_frozen');
    expect(unpinned.summary.planStatus).toBe('blocked_on_fixture_qualification');

    const candidate = {
      revision: '20261201.182928.392', platform: 'darwin-arm64',
      appAsarSha256: '4942972fe540b847f9ec3cdc35e263d45ad349259d58f97421b2507eacf86bb6',
      sidecarSha256: '04efef8c5a5091bbca40ac5af90cc6319fc2d6febd2725f619950b363c8090a1', signed: false,
    };
    const frozen = createProtocol(changed, bytesFor(changed), registry, registryBytes, candidate, Buffer.from(JSON.stringify(candidate)));
    expect(frozen.runSlots[0].state).toBe('pending');
    expect(frozen.candidateRevision).toBe(candidate.revision);
    expect(frozen.candidateHashes).toMatchObject({ appAsarSha256: candidate.appAsarSha256, sidecarSha256: candidate.sidecarSha256 });
    expect(frozen.source.candidateManifestSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects matrix, fixture registry, and candidate bytes that differ from their parsed objects', () => {
    expect(() => createProtocol(matrix, Buffer.from('{}'))).toThrow('evaluation_matrix_source_mismatch');

    const registry = { schemaVersion: 1, fixtures: [] };
    expect(() => createProtocol(matrix, matrixBytes, registry, Buffer.from('{"schemaVersion":1,"fixtures":[{}]}')))
      .toThrow('evaluation_fixture_registry_source_mismatch');

    const candidate = {
      revision: 'candidate', platform: 'darwin-arm64', appAsarSha256: '0'.repeat(64),
      sidecarSha256: '1'.repeat(64), signed: false,
    };
    expect(() => createProtocol(matrix, matrixBytes, registry, bytesFor(registry), candidate, Buffer.from('{}')))
      .toThrow('evaluation_candidate_source_mismatch');
  });

  it('rejects distinct scenario IDs that normalize to the same frozen run ID', () => {
    const changed = structuredClone(matrix);
    const selected = changed.scenarios.filter((row: any) => row.configurations.includes('external-real')).slice(0, 2);
    selected[0].id = 'protocol:collision';
    selected[1].id = 'protocol/collision';
    refreshGroundTruthHash(changed);
    expect(() => createProtocol(changed, bytesFor(changed))).toThrow('evaluation_run_id_collision');
  });

  it('rejects incomplete candidate manifests instead of freezing a partial package identity', () => {
    expect(() => createProtocol(matrix, matrixBytes, { schemaVersion: 1, fixtures: [] }, Buffer.from(JSON.stringify({ schemaVersion: 1, fixtures: [] })), {
      revision: 'candidate', platform: 'darwin-arm64', appAsarSha256: '0'.repeat(64), signed: false,
    }, Buffer.from(JSON.stringify({
      revision: 'candidate', platform: 'darwin-arm64', appAsarSha256: '0'.repeat(64), signed: false,
    })))).toThrow('evaluation_candidate_freeze_invalid');
  });
});

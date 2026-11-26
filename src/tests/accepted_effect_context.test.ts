import { describe, it, expect } from 'vitest';
import { AcceptedEffectHistory } from '../core/verification_evidence';
import type { SidecarEffectAssessment } from '../core/rust_sidecar_client';
const assessment = (generation: number, revision = 1): SidecarEffectAssessment => ({ taskId: 'task', actionId: `action-${generation}`, objectiveRevision: revision,
  beforeGeneration: generation - 1, afterGeneration: generation, effect: 'not_confirmed', impact: 'requires_adaptation',
  assessor: 'local_reasoning', evidence: [], uncertainty: 'SYNTHETIC_UNTRUSTED_MODEL_PROSE' });
const operation = { actionType: 'click', executionStatus: 'succeeded' as const, expectedEffect: 'The public results are visible.' };
describe('Bounded Rust-accepted effect context', () => {
  it('preserves operation/effect/impact and the complete sanitized expectation as distinct fields', () => {
    const history = new AcceptedEffectHistory();
    const expected = 'Restrição autorizada café 🦜. '.repeat(80) + ' Não enviar formulário.';
    history.record(assessment(2), { ...operation, expectedEffect: expected });
    expect(history.snapshot(1)).toMatchObject({ source: 'rust_accepted_effect_assessments', scope: 'current_runtime_only', totalAccepted: 1, included: 1, omitted: 0,
      results: [{ actionType: 'click', executionStatus: 'succeeded', effect: 'not_confirmed', impact: 'requires_adaptation', expectedEffect: expected, beforeGeneration: 1, afterGeneration: 2 }] });
    expect(JSON.stringify(history.snapshot(1))).not.toContain('SYNTHETIC_UNTRUSTED_MODEL_PROSE');
    expect(JSON.stringify(history.snapshot(1))).not.toContain('evidence');
  });
  it('keeps the latest four outcomes and declares older omissions without changing any retained expectation', () => {
    const history = new AcceptedEffectHistory();
    for (let generation = 2; generation <= 8; generation++) history.record(assessment(generation), operation);
    const value = history.snapshot(1);
    expect(value).toMatchObject({ totalAccepted: 7, included: 4, omitted: 3 });
    expect(value.results.map(row => row.afterGeneration)).toEqual([5, 6, 7, 8]);
  });
  it('ignores duplicate/older generations and cannot revive the previous objective revision', () => {
    const history = new AcceptedEffectHistory();
    history.record(assessment(3), operation); history.record(assessment(3), operation); history.record(assessment(2), operation);
    expect(history.snapshot(1).totalAccepted).toBe(1);
    history.reset(2); history.record(assessment(4, 1), operation);
    expect(history.snapshot(2)).toMatchObject({ totalAccepted: 0, results: [] });
    history.record(assessment(5, 2), operation);
    expect(history.snapshot(2).results).toHaveLength(1);
    expect(history.snapshot(1).results).toEqual([]);
  });
  it('does not restore history by inventing outcomes and does not expose mutable store entries', () => {
    const history = new AcceptedEffectHistory(true);
    expect(history.snapshot(3)).toMatchObject({ priorRuntimeHistory: 'not_restored', totalAccepted: 0, results: [] });
    const source = assessment(10, 3); const op = { ...operation }; history.record(source, op);
    source.effect = 'confirmed'; op.expectedEffect = 'Injected later';
    history.snapshot(3).results[0].expectedEffect = 'Mutated context';
    expect(history.snapshot(3).results[0]).toMatchObject({ effect: 'not_confirmed', expectedEffect: operation.expectedEffect });
  });
});

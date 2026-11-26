import { describe, expect, it } from 'vitest';
import { DecisionGate, type DecisionGateName } from '../ai/decision_gate';

const replayFixtures = [
  ['successful-navigation', 'pre-execution', 'proceed', true],
  ['ambiguous-target', 'pre-execution', 'defer', true],
  ['inconclusive-verification', 'post-observation', 'retry', true],
  ['effect-triage-visual-needed', 'effect-triage', 'visual_needed', false],
  ['retry', 'loop-recovery', 'retry', true],
  ['recovery', 'loop-recovery', 'request_replan', true],
  ['sensitive-action', 'pre-execution', 'defer', true],
  ['repeated-loop', 'loop-recovery', 'abort', true],
] as const;

describe('Laya deterministic replay fixtures', () => {
  it('keeps decision orchestration responsive on the main event loop', async () => {
    const gate = new DecisionGate({ model: 'replay', version: '1', decide: async () => ({ answers: { control: { type: 'choice' as const, choice: 'defer', probabilities: { defer: 1 }, confidence: 1 } }, model: 'replay', version: '1', latencyMs: 0 }) }, { mode: 'active' });
    const started = Date.now();
    let turnCompleted = false;
    setImmediate(() => { turnCompleted = true; });
    await gate.evaluate({ gate: 'pre-execution', state: {}, questions: { control: { type: 'choice', instructions: 'control', options: { defer: 'defer' } } }, fallback: 'defer', allowedBranches: ['defer'] });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(turnCompleted).toBe(true);
    expect(Date.now() - started).toBeLessThan(100);
  });

  it('falls back once when the decision backend fails mid-task', async () => {
    const gate = new DecisionGate({ model: 'replay', version: '1', decide: async () => { throw new Error('backend unavailable'); } }, { mode: 'active', failureLimit: 1 });
    const input = { gate: 'post-observation' as const, state: {}, questions: { control: { type: 'choice' as const, instructions: 'control', options: { retry: 'retry' } } }, fallback: 'retry', allowedBranches: ['retry'] };
    await expect(gate.evaluate(input)).resolves.toMatchObject({ effectiveBranch: 'retry', applied: false, reason: 'error' });
    await expect(gate.evaluate(input)).resolves.toMatchObject({ effectiveBranch: 'retry', applied: false, reason: 'circuit-open' });
  });

  it('keeps the legacy branch identical in off and shadow modes', async () => {
    const client = { model: 'replay', version: '1', decide: async () => ({ answers: { control: { type: 'choice' as const, choice: 'proceed', probabilities: { proceed: 1 }, confidence: 1 } }, model: 'replay', version: '1', latencyMs: 0 }) };
    const input = { gate: 'pre-execution' as const, state: { fixture: 'shadow' }, questions: { control: { type: 'choice' as const, instructions: 'control', options: { proceed: 'proceed' } } }, fallback: 'defer', allowedBranches: ['proceed'] };
    const off = await new DecisionGate(client, { mode: 'off' }).evaluate(input);
    const shadow = await new DecisionGate(client, { mode: 'shadow' }).evaluate(input);
    expect(shadow.effectiveBranch).toBe(off.effectiveBranch);
    expect(shadow.applied).toBe(false);
    expect(shadow.reason).toBe('shadow');
  });

  it('counts synthetic replay events across four gates, including advisory verification', async () => {
    const metrics = new Map<DecisionGateName, { total: number; applied: number; branchChanges: number }>();
    for (const [name, gateName, branch, shouldApply] of replayFixtures) {
      const gate = new DecisionGate({ model: 'replay', version: '1', decide: async () => ({
        answers: { control: { type: 'choice', choice: branch, probabilities: { [branch]: 1 }, confidence: 1 } },
        model: 'replay', version: '1', latencyMs: 0,
      }) }, { mode: 'active', thresholds: { [gateName]: 0.9 } });
      const result = await gate.evaluate({ gate: gateName, state: { fixture: name }, questions: { control: { type: 'choice', instructions: 'control', options: { [branch]: branch } } }, fallback: 'defer', allowedBranches: [branch] });
      const metric = metrics.get(gateName) ?? { total: 0, applied: 0, branchChanges: 0 };
      metric.total += 1;
      metric.applied += Number(result.applied);
      metric.branchChanges += Number(result.effectiveBranch !== branch);
      metrics.set(gateName, metric);
      expect(result.applied).toBe(shouldApply);
      if (gateName === 'effect-triage') expect(result).toMatchObject({ reason: 'advisory', effectiveBranch: 'defer', proposedBranch: branch });
    }
    expect(metrics.get('effect-triage')).toMatchObject({ total: 1, applied: 0, branchChanges: 1 });
    expect(metrics.size).toBe(4);
    for (const metric of metrics.values()) expect(metric.total).toBeGreaterThan(0);
  });

});

import { describe, expect, it, vi } from 'vitest';
import { buildAgentContext } from '../../agents/context_builder';
import { compactContext } from '../../agents/agent_loop_runtime';
import { evaluatePermission } from '../../agents/agent_permissions';
import { runWithConcurrency } from '../../agents/concurrency';

describe('agent loop runtime integration invariants', () => {
  it('keeps authorization, bounded context and independent work compatible', async () => {
    const command = { type: 'navigate', data: { url: 'https://example.com' } } as const;
    expect(evaluatePermission(command).decision).toBe('allow');
    expect(evaluatePermission(command, [{ commandType: 'navigate', decision: 'deny', reason: 'blocked' }]).decision).toBe('deny');

    const context = buildAgentContext({ system: 'system', history: [{ role: 'user', content: 'goal' }], page: 'page', results: [{ ok: true }], maxChars: 40 });
    const bounded = compactContext(context.text, 40);
    expect(bounded.text.length).toBeLessThanOrEqual(40);

    let active = 0;
    let peak = 0;
    const values = await runWithConcurrency([1, 2, 3, 4], async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active -= 1;
      return value;
    }, 2);
    expect(peak).toBeLessThanOrEqual(2);
    expect(values).toEqual([1, 2, 3, 4]);
  });

  it('does not invoke a denied executor', async () => {
    const execute = vi.fn();
    const policy = evaluatePermission({ type: 'navigate', data: { url: 'https://example.com' } }, [
      { commandType: 'navigate', decision: 'deny', reason: 'test' },
    ]);
    if (policy.decision === 'allow') execute();
    expect(execute).not.toHaveBeenCalled();
  });
});

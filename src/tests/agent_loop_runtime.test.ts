import { describe, expect, it } from 'vitest';
import { compactContext, createAgentLoopState, finishLoop, canContinue, reconcileStepProgress, SqliteChecklistStore } from '../agents/agent_loop_runtime';
import { evaluatePermission } from '../agents/agent_permissions';
import { PermissionManager } from '../agents/agent_permissions';
import { buildAgentContext } from '../agents/context_builder';
import { runWithConcurrency } from '../agents/concurrency';

describe('agent loop runtime contracts', () => {
  it('enforces terminal state and limits', () => {
    const state = createAgentLoopState({ maxRounds: 1 });
    state.round = 1;
    expect(canContinue(state)).toBe(false);
    finishLoop(state, 'limit');
    expect(state.phase).toBe('complete');
    expect(state.terminalReason).toBe('limit');
  });

  it('compacts while preserving beginning and recent context', () => {
    const result = compactContext('BEGIN' + 'x'.repeat(100) + 'END', 40);
    expect(result.compacted).toBe(true);
    expect(result.text).toContain('BEGIN');
    expect(result.text).toContain('END');
  });

  it('reconciles a confirmed step and counts a repeated model step as correction', () => {
    const state = reconcileStepProgress({
      state: { completedSteps: 1, pendingStep: 2, planSteps: 3, corrections: 0 },
      modelStep: 1,
      planSteps: 3,
      execution: [{ id: 'tool-1', command: { type: 'checkCDP', data: {} }, status: 'success', attempt: 1, startedAt: 1, finishedAt: 2 }],
    });
    expect(state.completedSteps).toBe(2);
    expect(state.pendingStep).toBe(3);
    expect(state.corrections).toBe(1);
  });

  it('applies deny before allow and asks for mutations', () => {
    const command = { type: 'navigate', data: { url: 'https://example.com' } } as const;
    expect(evaluatePermission(command, [
      { commandType: 'navigate', decision: 'allow', reason: 'allow' },
      { commandType: 'navigate', decision: 'deny', reason: 'deny' },
    ]).decision).toBe('deny');
    expect(evaluatePermission(command).decision).toBe('ask');
    expect(evaluatePermission({ type: 'checkCDP', data: {} }).decision).toBe('allow');
  });

  it('allows ordinary clicks and escalates only explicitly sensitive clicks', () => {
    expect(evaluatePermission({ type: 'clickId', data: { id: 3 } }).decision).toBe('allow');
    expect(evaluatePermission({ type: 'clickId', data: { id: 3, sensitive: true } }).decision).toBe('ask');
  });

  it('resolves a permission request exactly once', async () => {
    let requestId = '';
    const manager = new PermissionManager({ timeoutMs: 1000, onRequest: (request) => { requestId = request.id; } });
    const pending = manager.request({ type: 'navigate', data: { url: 'https://example.com' } });
    expect(manager.resolve(requestId, true)).toBe(true);
    expect(manager.resolve(requestId, true)).toBe(false);
    await expect(pending).resolves.toBe(true);
  });

  it('builds context with history, page and bounded results', () => {
    const context = buildAgentContext({ system: 'SYSTEM', history: [{ role: 'user', content: 'go' }], page: 'PAGE', results: [{ status: 'success' }], maxChars: 1000 });
    expect(context.text).toContain('SYSTEM');
    expect(context.text).toContain('PAGE');
    expect(context.text).toContain('Tool results');
  });

  it('limits independent work to ten concurrent tasks and preserves order', async () => {
    let active = 0;
    let peak = 0;
    const values = await runWithConcurrency(Array.from({ length: 25 }, (_, index) => index), async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active -= 1;
      return value * 2;
    });
    expect(peak).toBeLessThanOrEqual(10);
    expect(values).toEqual(Array.from({ length: 25 }, (_, index) => index * 2));
  });

  it('persists and restores macro-goal checklist in SqliteChecklistStore', () => {
    const store = new SqliteChecklistStore(':memory:');
    const session = 'test-session-1';
    
    expect(store.load(session)).toBeNull();

    store.save(session, {
      goal: 'Order product',
      currentStepIndex: 1,
      steps: [
        { id: '1', description: 'Search', action: 'type', status: 'completed', successCriteria: 'Done' },
        { id: '2', description: 'Click buy', action: 'click', status: 'in_progress', successCriteria: 'Cart opened' }
      ]
    });

    const loaded = store.load(session);
    expect(loaded).not.toBeNull();
    expect(loaded?.goal).toBe('Order product');
    expect(loaded?.currentStepIndex).toBe(1);
    expect(loaded?.steps).toHaveLength(2);
    expect(loaded?.steps[0].status).toBe('completed');

    store.clear(session);
    expect(store.load(session)).toBeNull();
  });
});

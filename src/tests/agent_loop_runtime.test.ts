import { describe, expect, it } from 'vitest';
import {
  compactContext,
  createAgentLoopState,
  finishLoop,
  canContinue,
  reconcileStepProgress,
  MemoryChecklistStore,
  executeMacroActionChunk,
  detectStateDrift,
} from '../agents/agent_loop_runtime';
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
    expect(evaluatePermission(command).decision).toBe('allow');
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

  it('keeps the TypeScript compatibility checklist in memory; durable task state belongs to Rust', () => {
    const store = new MemoryChecklistStore();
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

  it('executes macro-action chunks sequentially with fast error bounding', async () => {
    const executed: string[] = [];
    const mockExecutor = async (cmd: any) => {
      if (cmd.type === 'click' && cmd.data.name === 'Fail') {
        throw new Error('Element disconnected');
      }
      executed.push(`${cmd.type}:${cmd.data.name || cmd.data.text || ''}`);
    };

    const step = {
      id: 'step_form_fill',
      description: 'Fill checkout form',
      action: 'macroAction',
      type: 'macro' as const,
      status: 'pending' as const,
      successCriteria: 'Form filled',
      subActions: [
        { type: 'replaceText' as const, data: { text: 'John', name: 'firstName' } },
        { type: 'replaceText' as const, data: { text: 'Doe', name: 'lastName' } },
        { type: 'click' as const, data: { name: 'submitBtn' } },
      ],
    };

    const res = await executeMacroActionChunk(step, mockExecutor);
    expect(res.success).toBe(true);
    expect(res.executedCount).toBe(3);
    expect(executed).toEqual(['replaceText:firstName', 'replaceText:lastName', 'click:submitBtn']);

    // Test with failing sub-action
    const failingStep = {
      ...step,
      subActions: [
        { type: 'replaceText' as const, data: { text: 'John', name: 'firstName' } },
        { type: 'click' as const, data: { name: 'Fail' } },
        { type: 'click' as const, data: { name: 'neverReached' } },
      ],
    };

    const failRes = await executeMacroActionChunk(failingStep, mockExecutor);
    expect(failRes.success).toBe(false);
    expect(failRes.executedCount).toBe(1);
    expect(failRes.error).toContain('Element disconnected');
  });

  it('detects state drift when URL or expected DOM nodes mutate', () => {
    const noDrift = detectStateDrift({
      expectedUrl: 'https://example.com/checkout',
      currentUrl: 'https://example.com/checkout',
      expectedNodeNames: ['Submit', 'Cancel'],
      currentNodeNames: ['Submit', 'Cancel', 'Help'],
    });
    expect(noDrift.drifted).toBe(false);

    const urlDrift = detectStateDrift({
      expectedUrl: 'https://example.com/checkout',
      currentUrl: 'https://example.com/error',
    });
    expect(urlDrift.drifted).toBe(true);
    expect(urlDrift.reason).toContain('URL changed unexpectedly');

    const domDrift = detectStateDrift({
      expectedNodeNames: ['Submit Order'],
      currentNodeNames: ['Loading spinner...'],
    });
    expect(domDrift.drifted).toBe(true);
    expect(domDrift.reason).toContain('Missing expected elements');
  });
});

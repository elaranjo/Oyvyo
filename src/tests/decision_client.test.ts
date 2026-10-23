import { describe, expect, it, vi } from 'vitest';
import os from 'os';
import path from 'path';
import fs from 'fs/promises';
import { DecisionNotReadyError, DecisionValidationError, validateDecisionResponse, type DecisionRequest, type DecisionResponse } from '../ai/decision_client';
import { ACTIVE_PROMOTION_THRESHOLDS, DEFAULT_DECISION_TIMEOUT_MS, DecisionGate, sanitizeDecisionState } from '../ai/decision_gate';
import { LAYA_ENGLISH_MANIFEST, validateLayaManifest } from '../ai/laya_manifest';
import { normalizeLayaResult } from '../ai/laya_client';
import { buildDecisionContext, DECISION_CONTEXT_VERSION } from '../ai/decision_context';
import { LayaDecisionClient, assertLayaLifecycleTransition } from '../ai/laya_client';

const request: DecisionRequest = {
  gate: 'post-observation',
  state: { result: 'success' },
  instructionLanguage: 'en',
  questions: { next: { type: 'choice', instructions: 'next', options: { continue: 'continue', defer: 'defer' } } },
};

const response = {
  answers: { next: { type: 'choice' as const, choice: 'continue', probabilities: { continue: 0.92, defer: 0.08 }, confidence: 0.92 } },
  model: 'laya-multilingual', version: 'test', latencyMs: 4,
};

describe('typed decision contract', () => {
  it('allows the measured warm Laya inference time under the production default budget', async () => {
    vi.useFakeTimers();
    try {
      const gate = new DecisionGate({ model: 'laya-onnx', version: 'test', decide: async () => {
        await new Promise(resolve => setTimeout(resolve, 900));
        return response;
      } });
      const evaluation = gate.evaluate({ gate: 'post-observation', state: {}, questions: request.questions,
        fallback: 'defer', allowedBranches: ['continue', 'defer'] });

      expect(DEFAULT_DECISION_TIMEOUT_MS).toBeGreaterThan(900);
      await vi.advanceTimersByTimeAsync(900);
      await expect(evaluation).resolves.toMatchObject({ effectiveBranch: 'continue', applied: true, reason: 'applied' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects illegal lifecycle transitions and accepts the documented path', () => {
    expect(() => assertLayaLifecycleTransition('unavailable', 'ready')).toThrow(/Illegal Laya lifecycle/);
    expect(() => assertLayaLifecycleTransition('unavailable', 'downloading')).not.toThrow();
    expect(() => assertLayaLifecycleTransition('downloading', 'verifying')).not.toThrow();
    expect(() => assertLayaLifecycleTransition('verifying', 'loading')).not.toThrow();
    expect(() => assertLayaLifecycleTransition('loading', 'ready')).not.toThrow();
    expect(() => assertLayaLifecycleTransition('ready', 'unloading')).not.toThrow();
    expect(() => assertLayaLifecycleTransition('unloading', 'unavailable')).not.toThrow();
  });

  it('validates choices, scores and probabilities', () => {
    expect(validateDecisionResponse(request, response).answers.next).toEqual(response.answers.next);
    expect(() => validateDecisionResponse(request, { ...response, answers: { next: { ...response.answers.next, choice: 'unknown' } } })).toThrow(DecisionValidationError);
  });

  it('requires English instructions at the Laya boundary', () => {
    expect(() => validateDecisionResponse({ ...request, instructionLanguage: 'pt-BR' as 'en' }, response)).toThrow(/English/);
  });

  it('validates score and noul primitives', () => {
    const scoreRequest: DecisionRequest = { ...request, questions: { urgency: { type: 'score', instructions: 'urgency', criteria: ['low', 'high'] } } };
    expect(validateDecisionResponse(scoreRequest, {
      answers: { urgency: { type: 'score', score: 0.8, distribution: [0.2, 0.8], confidence: 0.8 } }, model: 'test', version: '1', latencyMs: 1,
    }).answers.urgency.type).toBe('score');
    const noulRequest: DecisionRequest = { ...request, questions: { risky: { type: 'noul', instructions: 'risky' } } };
    expect(validateDecisionResponse(noulRequest, {
      answers: { risky: { type: 'noul', noul: 0.1, confidence: 0.9 } }, model: 'test', version: '1', latencyMs: 1,
    }).answers.risky.type).toBe('noul');
  });

  it('emits bounded telemetry without decision state or sentinel secrets', async () => {
    const events: unknown[] = [];
    const gate = new DecisionGate({ model: 'fixture', version: '1', decide: async () => ({
      answers: { next: { type: 'choice', choice: 'defer', probabilities: { continue: 0, defer: 1 }, confidence: 1 } },
      model: 'fixture', version: '1', latencyMs: 1,
    }) }, { mode: 'active', onEvent: event => events.push(event) });
    await gate.evaluate({ gate: 'pre-execution', state: { password: 'sentinel-secret' }, questions: request.questions, fallback: 'defer', allowedBranches: ['defer'] });
    expect(JSON.stringify(events)).not.toContain('sentinel-secret');
    expect(events[0]).toMatchObject({ gate: 'pre-execution', effectiveBranch: 'defer', reason: 'applied' });
  });

  it('normalizes the published Laya response shape', () => {
    const normalized = normalizeLayaResult({
      model: 'laya',
      answers: {
        next: { type: 'choice', choice: 'continue', probabilities: { continue: 0.9, defer: 0.1 }, confidence: 0.8, answer_confidence: 0.8, rl_agent: { act_probability: 0.9 } },
        urgency: { type: 'score', score: 0.5, legend: { low: 'low', high: 'high' }, probabilities: { low: 0.5, high: 0.5 }, confidence: 0.5, answer_confidence: 0.5, rl_agent: { act_probability: 0.5 } },
        risky: { type: 'noul', noul: 0.2, answer_confidence: 0.8, rl_agent: { act_probability: 0.8 } },
      },
      usage: { input_tokens: 12, output_tokens: 0 },
    }, 'laya', 'fixture', 3);
    expect(normalized.answers.next).toMatchObject({ type: 'choice', choice: 'continue' });
    expect(normalized.answers.urgency).toMatchObject({ type: 'score', distribution: [0.5, 0.5] });
    expect(normalized.answers.risky).toMatchObject({ type: 'noul', noul: 0.2, confidence: 0.8 });
  });

  it('rejects incomplete manifest metadata', () => {
    expect(() => validateLayaManifest(LAYA_ENGLISH_MANIFEST)).not.toThrow();
    expect(() => validateLayaManifest({ ...LAYA_ENGLISH_MANIFEST, artifacts: [] })).toThrow();
  });

  it('sanitizes sensitive and oversized state', () => {
    const state = sanitizeDecisionState({ password: 'secret', body: 'x'.repeat(50) }, 40);
    expect(state).not.toHaveProperty('password', 'secret');
    expect(JSON.stringify(state).length).toBeLessThanOrEqual(40);
  });

  it('builds versioned bounded contexts for every gate', () => {
    const context = buildDecisionContext({ gate: 'loop-recovery', goal: 'x'.repeat(2_000), observation: 'y'.repeat(2_000), allowedBranches: ['defer', 'abort'] });
    expect(context.version).toBe(DECISION_CONTEXT_VERSION);
    expect(context.gate).toBe('loop-recovery');
    expect(JSON.stringify(context.state).length).toBeLessThanOrEqual(12_000);
  });

  it('applies active decisions and falls back in shadow mode', async () => {
    const client = { model: 'test', version: '1', decide: async () => response };
    const active = new DecisionGate(client, { mode: 'active' });
    const shadow = new DecisionGate(client, { mode: 'shadow' });
    const input = { gate: 'post-observation' as const, state: {}, questions: request.questions, fallback: 'defer', allowedBranches: ['continue', 'defer'] };
    await expect(active.evaluate(input)).resolves.toMatchObject({ effectiveBranch: 'continue', applied: true });
    await expect(shadow.evaluate(input)).resolves.toMatchObject({ effectiveBranch: 'defer', applied: false, reason: 'shadow' });
  });

  it('keeps active-mode promotion criteria conservative and fails closed below confidence', async () => {
    expect(ACTIVE_PROMOTION_THRESHOLDS.minConfidence).toBeGreaterThanOrEqual(0.9);
    expect(ACTIVE_PROMOTION_THRESHOLDS.maxFallbackRate).toBeLessThanOrEqual(0.05);
    const gate = new DecisionGate({ model: 'fixture', version: '1', decide: async () => ({
      answers: { next: { type: 'choice', choice: 'continue', probabilities: { continue: 0.89, defer: 0.11 }, confidence: 0.89 } },
      model: 'fixture', version: '1', latencyMs: 1,
    }) }, { mode: 'active', thresholds: { 'pre-execution': ACTIVE_PROMOTION_THRESHOLDS.minConfidence } });
    await expect(gate.evaluate({ ...request, gate: 'pre-execution', fallback: 'defer', allowedBranches: ['continue'] })).resolves.toMatchObject({ effectiveBranch: 'defer', reason: 'defer' });
  });

  it('falls back on low confidence and backend errors', async () => {
    const lowConfidence = { model: 'test', version: '1', decide: async () => ({ ...response, answers: { next: { ...response.answers.next, confidence: 0.1, probabilities: { continue: 0.1, defer: 0.9 } } } }) };
    const failing = { model: 'test', version: '1', decide: async () => { throw new Error('offline'); } };
    const input = { gate: 'post-observation' as const, state: {}, questions: request.questions, fallback: 'defer', allowedBranches: ['continue', 'defer'] };
    await expect(new DecisionGate(lowConfidence, { mode: 'active' }).evaluate(input)).resolves.toMatchObject({ effectiveBranch: 'defer', reason: 'defer' });
    await expect(new DecisionGate(failing, { mode: 'active' }).evaluate(input)).resolves.toMatchObject({ effectiveBranch: 'defer', reason: 'error' });
  });

  it('uses the configured fallback while Laya is warming without counting a backend failure', async () => {
    const warming = { model: 'laya-onnx', version: '1', decide: async () => { throw new DecisionNotReadyError('Laya is verifying'); } };
    const gate = new DecisionGate(warming, { mode: 'active' });
    await expect(gate.evaluate({ ...request, gate: 'post-observation', fallback: 'continue', allowedBranches: ['continue'] }))
      .resolves.toMatchObject({ effectiveBranch: 'continue', applied: false, reason: 'not-ready' });
    expect(gate.getFailures()).toBe(0);
  });

  it('opens the circuit after repeated failures and recovers on success', async () => {
    let calls = 0;
    const client = { model: 'test', version: '1', decide: async () => {
      calls += 1;
      if (calls < 3) throw new Error('offline');
      return response;
    } };
    const gate = new DecisionGate(client, { mode: 'active', failureLimit: 2 });
    const input = { gate: 'post-observation' as const, state: {}, questions: request.questions, fallback: 'defer', allowedBranches: ['continue', 'defer'] };
    await gate.evaluate(input);
    await gate.evaluate(input);
    await expect(gate.evaluate(input)).resolves.toMatchObject({ reason: 'circuit-open' });
    expect(calls).toBe(2);
  });

  it('routes intent via routeIntent helper between chat and automation', async () => {
    const chatClient = {
      model: 'test',
      version: '1',
      decide: async () => ({
        answers: { route: { type: 'choice' as const, choice: 'chat', probabilities: { chat: 0.95, automation: 0.05 }, confidence: 0.95 } },
        model: 'test',
        version: '1',
        latencyMs: 10,
      }),
    };
    const gate = new DecisionGate(chatClient, { mode: 'active' });
    const result = await gate.routeIntent({ message: 'Olá, você pode me explicar o que é o Oyvyo?' });
    expect(result.route).toBe('chat');
    expect(result.applied).toBe(true);
    expect(result.confidence).toBe(0.95);
  });

  it('supports escalate_to_visual in loop-recovery gate', async () => {
    const recoveryClient = {
      model: 'test',
      version: '1',
      decide: async () => ({
        answers: { control: { type: 'choice' as const, choice: 'escalate_to_visual', probabilities: { escalate_to_visual: 0.92, abort: 0.08, retry: 0.0 }, confidence: 0.92 } },
        model: 'test',
        version: '1',
        latencyMs: 12,
      }),
    };
    const gate = new DecisionGate(recoveryClient, { mode: 'active' });
    const result = await gate.evaluate({
      gate: 'loop-recovery',
      state: { attempts: 2, lastError: 'element covered by modal' },
      questions: {
        control: {
          type: 'choice',
          instructions: 'Choose recovery branch',
          options: { retry: 'Retry', escalate_to_visual: 'Switch to visual', abort: 'Abort' },
        },
      },
      fallback: 'retry',
      allowedBranches: ['retry', 'escalate_to_visual', 'abort'],
    });
    expect(result.effectiveBranch).toBe('escalate_to_visual');
    expect(result.applied).toBe(true);
  });

  it('downloads, verifies and reuses a complete test bundle without network bytes', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'laya-test-'));
    const manifest = {
      id: 'fixture', checkpoint: 'fixture/repo', revision: '0123456789012345678901234567890123456789',
      license: 'Apache-2.0', adapterPackage: '@receptron/laya', adapterVersion: '0.1.2',
      artifacts: [{ path: 'fixture.bin', sizeBytes: 5, sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' }],
    } as const;
    let calls = 0;
    const client = new LayaDecisionClient({ cacheDir: root, manifest, fetchImpl: (async () => {
      calls += 1;
      return new Response('hello');
    }) as typeof fetch });
    const first = await (client as any).ensureBundle();
    expect(await fs.readFile(path.join(first, 'fixture.bin'), 'utf8')).toBe('hello');
    expect(calls).toBe(1);
    await (client as any).ensureBundle();
    expect(calls).toBe(1);
    await fs.writeFile(path.join(first, 'fixture.bin'), 'bad');
    await (client as any).ensureBundle();
    expect(calls).toBe(2);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('preserves Laya in memory when chat is open and rejects normal unload', async () => {
    const client = new LayaDecisionClient();
    client.setChatOpen(true);
    expect(client.isChatActive()).toBe(true);

    await client.unload();
    expect(client.isChatActive()).toBe(true);

    client.setChatOpen(false);
    expect(client.isChatActive()).toBe(false);
    await expect(client.unload()).resolves.toBeUndefined();
  });

  it('evaluates preconditions and obstacles with local fast gate in active mode', async () => {
    const mockClient = {
      model: 'laya-fast',
      version: '1.0',
      decide: async (req: DecisionRequest): Promise<DecisionResponse> => {
        if (req.gate === 'pre-execution') {
          return {
            answers: { status: { type: 'choice' as const, choice: 'ready', probabilities: { ready: 0.95, blocked: 0.05 }, confidence: 0.95 } },
            model: 'laya-fast',
            version: '1.0',
            latencyMs: 8,
          };
        }
        if (req.gate === 'obstacle-check') {
          return {
            answers: { obstacle: { type: 'choice' as const, choice: 'cookie', probabilities: { cookie: 0.93, login: 0.02, captcha: 0.01, none: 0.04 }, confidence: 0.93 } },
            model: 'laya-fast',
            version: '1.0',
            latencyMs: 12,
          };
        }
        return {
          answers: {},
          model: 'laya-fast',
          version: '1.0',
          latencyMs: 5,
        };
      },
    };

    const gate = new DecisionGate(mockClient, { mode: 'active' });

    const pre = await gate.evaluatePrecondition({ actionType: 'click', targetName: 'Submit' });
    expect(pre.proceed).toBe(true);
    expect(pre.confidence).toBe(0.95);
    expect(pre.applied).toBe(true);

    const obstacle = await gate.evaluateObstacle({ pageTitle: 'Store', visibleText: 'Accept cookies to proceed' });
    expect(obstacle.hasObstacle).toBe(true);
    expect(obstacle.obstacleType).toBe('cookie');
    expect(obstacle.confidence).toBe(0.93);
  });

  it('trips circuit breaker after consecutive failures and bounds latency', async () => {
    let failCount = 0;
    const failingClient = {
      model: 'unstable',
      version: '1.0',
      decide: async () => {
        failCount += 1;
        throw new Error('Inference failure');
      },
    };

    const gate = new DecisionGate(failingClient, { mode: 'active', failureLimit: 2, timeoutMs: 50 });
    expect(gate.isCircuitOpen()).toBe(false);

    // Fail 1
    const res1 = await gate.evaluatePrecondition({ actionType: 'click' });
    expect(res1.reason).toBe('error');

    // Fail 2
    const res2 = await gate.evaluatePrecondition({ actionType: 'click' });
    expect(res2.reason).toBe('error');

    // Circuit should be open
    expect(gate.isCircuitOpen()).toBe(true);
    const res3 = await gate.evaluatePrecondition({ actionType: 'click' });
    expect(res3.reason).toBe('circuit-open');
    expect(failCount).toBe(2); // no 3rd call made to failing client

    gate.resetCircuit();
    expect(gate.isCircuitOpen()).toBe(false);
  });
});

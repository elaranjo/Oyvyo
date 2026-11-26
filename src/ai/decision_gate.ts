import type {
  DecisionAnswer,
  DecisionClient,
  DecisionMode,
  DecisionQuestions,
  DecisionRequest,
  DecisionResponse,
} from './decision_client';
import { DecisionNotReadyError, DecisionValidationError, validateDecisionResponse } from './decision_client';
import { isVerificationTriage, LAYA_VERIFICATION_POLICY } from './laya_verification_policy';

export type DecisionGateName =
  | 'pre-execution'
  | 'post-observation'
  | 'effect-triage'
  | 'completion-triage'
  | 'loop-recovery'
  | 'intent-route'
  | 'obstacle-check';
export type DecisionBranch = string;

/** Conservative minimum confidence required before enabling active mode. */
export const ACTIVE_PROMOTION_THRESHOLDS = Object.freeze({
  minConfidence: 0.9,
  maxFallbackRate: 0.05,
  maxDisagreementRate: 0.1,
});

/** Warm inference for the pinned Laya ONNX bundle takes about 0.9 s on the reference Mac. */
export const DEFAULT_DECISION_TIMEOUT_MS = 2_500;

export interface DecisionGateOptions {
  mode?: DecisionMode;
  thresholds?: Partial<Record<DecisionGateName, number>>;
  timeoutMs?: number;
  failureLimit?: number;
  onEvent?: (event: DecisionGateEvent) => void;
}

export interface DecisionGateRequest {
  gate: DecisionGateName;
  state: string | Record<string, unknown>;
  questions: DecisionQuestions;
  fallback: DecisionBranch;
  allowedBranches: readonly DecisionBranch[];
}

export interface DecisionGateEvent {
  gate: DecisionGateName;
  proposedBranch?: DecisionBranch;
  effectiveBranch: DecisionBranch;
  confidence?: number;
  threshold: number;
  latencyMs: number;
  model?: string;
  version?: string;
  applied: boolean;
  reason: 'off' | 'shadow' | 'advisory' | 'applied' | 'defer' | 'invalid' | 'timeout' | 'not-ready' | 'error' | 'circuit-open';
}

export interface DecisionGateResult {
  effectiveBranch: DecisionBranch;
  proposedBranch?: DecisionBranch;
  response?: DecisionResponse;
  applied: boolean;
  reason: DecisionGateEvent['reason'];
}

function firstAnswer(response: DecisionResponse): DecisionAnswer | undefined {
  return Object.values(response.answers)[0];
}

function answerBranch(answer: DecisionAnswer | undefined): { branch?: string; confidence?: number } {
  if (!answer) return {};
  if (answer.type === 'choice') return { branch: answer.choice, confidence: answer.confidence };
  return { confidence: answer.confidence };
}

function abortAfter(timeoutMs: number, parent?: AbortSignal): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const abort = () => controller.abort();
  parent?.addEventListener('abort', abort, { once: true });
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timeout);
      parent?.removeEventListener('abort', abort);
    },
  };
}

export class DecisionGate {
  private mode: DecisionMode;
  private readonly thresholds: Record<DecisionGateName, number>;
  private readonly timeoutMs: number;
  private readonly failureLimit: number;
  private failures = 0;
  private readonly onEvent?: (event: DecisionGateEvent) => void;

  constructor(private readonly client: DecisionClient | undefined, options: DecisionGateOptions = {}) {
    this.mode = options.mode ?? 'active';
    this.thresholds = {
      'pre-execution': options.thresholds?.['pre-execution'] ?? 0.8,
      'post-observation': options.thresholds?.['post-observation'] ?? 0.85,
      'effect-triage': options.thresholds?.['effect-triage'] ?? LAYA_VERIFICATION_POLICY.scoreThreshold,
      'completion-triage': options.thresholds?.['completion-triage'] ?? LAYA_VERIFICATION_POLICY.scoreThreshold,
      'loop-recovery': options.thresholds?.['loop-recovery'] ?? 0.9,
      'intent-route': options.thresholds?.['intent-route'] ?? 0.8,
      'obstacle-check': options.thresholds?.['obstacle-check'] ?? 0.85,
    };
    this.timeoutMs = options.timeoutMs ?? DEFAULT_DECISION_TIMEOUT_MS;
    this.failureLimit = Math.max(1, options.failureLimit ?? 3);
    this.onEvent = options.onEvent;
  }

  public getMode(): DecisionMode {
    return this.mode;
  }

  public setMode(mode: DecisionMode): void {
    this.mode = mode;
  }

  public updateOptions(options: Partial<DecisionGateOptions>): void {
    if (options.mode !== undefined) {
      this.mode = options.mode;
    }
    if (options.thresholds) {
      Object.assign(this.thresholds, options.thresholds);
    }
  }

  public isCircuitOpen(): boolean {
    return this.failures >= this.failureLimit;
  }

  public resetCircuit(): void {
    this.failures = 0;
  }

  public getFailures(): number {
    return this.failures;
  }

  /**
   * Triagem rápida de intenção (System-1 via Laya): classifica se a mensagem do usuário
   * é conversação livre / Q&A ou um comando que demanda automação do navegador.
   */
  public async routeIntent(
    input: { message: string; hasActiveAgent?: boolean },
    signal?: AbortSignal,
  ): Promise<{ route: 'chat' | 'automation'; confidence?: number; applied: boolean }> {
    const res = await this.evaluate(
      {
        gate: 'intent-route',
        state: sanitizeDecisionState({
          message: input.message.slice(0, 500),
          hasActiveAgent: Boolean(input.hasActiveAgent),
        }),
        questions: {
          route: {
            type: 'choice',
            instructions: 'Classify whether the user message is general chat or a browser automation command.',
            options: {
              chat: 'General conversation, greeting, question answering or summarization without UI actions.',
              automation: 'Direct request to navigate, search, fill forms, click elements or interact with web pages.',
            },
          },
        },
        fallback: 'automation',
        allowedBranches: ['chat', 'automation'],
      },
      signal,
    );

    return {
      route: (res.effectiveBranch === 'chat' ? 'chat' : 'automation') as 'chat' | 'automation',
      confidence: res.response ? Object.values(res.response.answers)[0]?.confidence : undefined,
      applied: res.applied,
    };
  }

  /**
   * Avalia a pré-condição antes de executar uma ação, bounded pelo timeout do gate.
   */
  public async evaluatePrecondition(
    input: {
      actionType: string;
      targetName?: string;
      targetRole?: string;
      targetDisabled?: boolean;
      stateSnippet?: string;
    },
    signal?: AbortSignal,
  ): Promise<{ proceed: boolean; confidence?: number; applied: boolean; reason: DecisionGateEvent['reason'] }> {
    if (input.targetDisabled) {
      return { proceed: false, confidence: 1.0, applied: true, reason: 'applied' };
    }

    const res = await this.evaluate(
      {
        gate: 'pre-execution',
        state: sanitizeDecisionState({
          actionType: input.actionType,
          targetName: input.targetName,
          targetRole: input.targetRole,
          snippet: input.stateSnippet?.slice(0, 500),
        }),
        questions: {
          status: {
            type: 'choice',
            instructions: 'Is the target element ready and unblocked for immediate interaction?',
            options: {
              ready: 'Target element exists, is visible, and ready for action.',
              blocked: 'Target element is obscured, disabled, loading, or not ready.',
            },
          },
        },
        fallback: 'ready',
        allowedBranches: ['ready', 'blocked'],
      },
      signal,
    );

    return {
      proceed: res.effectiveBranch === 'ready',
      confidence: res.response ? Object.values(res.response.answers)[0]?.confidence : undefined,
      applied: res.applied,
      reason: res.reason,
    };
  }

  /**
   * Detecta modais ou obstáculos bloqueantes na página, bounded pelo timeout do gate.
   */
  public async evaluateObstacle(
    input: { pageTitle?: string; visibleText?: string },
    signal?: AbortSignal,
  ): Promise<{ hasObstacle: boolean; obstacleType: 'cookie' | 'login' | 'captcha' | 'none'; confidence?: number; applied: boolean }> {
    const res = await this.evaluate(
      {
        gate: 'obstacle-check',
        state: sanitizeDecisionState({
          title: input.pageTitle,
          text: input.visibleText?.slice(0, 800),
        }),
        questions: {
          obstacle: {
            type: 'choice',
            instructions: 'Determine if there is a blocking overlay, cookie consent modal, or CAPTCHA.',
            options: {
              cookie: 'Cookie consent, GDPR banner, or privacy terms popup blocking the page.',
              login: 'Login or authentication modal blocking full view.',
              captcha: 'CAPTCHA or bot verification prompt detected.',
              none: 'No blocking overlays; page is clear for normal interaction.',
            },
          },
        },
        fallback: 'none',
        allowedBranches: ['cookie', 'login', 'captcha', 'none'],
      },
      signal,
    );

    const branch = res.effectiveBranch as 'cookie' | 'login' | 'captcha' | 'none';
    return {
      hasObstacle: branch !== 'none',
      obstacleType: branch,
      confidence: res.response ? Object.values(res.response.answers)[0]?.confidence : undefined,
      applied: res.applied,
    };
  }

  public async evaluate(request: DecisionGateRequest, signal?: AbortSignal): Promise<DecisionGateResult> {
    const threshold = this.thresholds[request.gate];
    if (this.mode === 'off' || !this.client) return this.finish(request, threshold, request.fallback, false, 'off');
    if (this.failures >= this.failureLimit) return this.finish(request, threshold, request.fallback, false, 'circuit-open');

    const timer = abortAfter(this.timeoutMs, signal);
    const started = Date.now();
    const decisionRequest: DecisionRequest = {
      gate: request.gate,
      state: request.state,
      questions: request.questions,
      instructionLanguage: 'en',
      signal: timer.signal,
    };
    try {
      const response = validateDecisionResponse(decisionRequest, await this.client.decide(decisionRequest));
      const extracted = answerBranch(firstAnswer(response));
      const valid = Boolean(extracted.branch && request.allowedBranches.includes(extracted.branch) && (extracted.confidence ?? 0) >= threshold);
      this.failures = 0;
      if (!valid) return this.finish(request, threshold, request.fallback, false, 'defer', response, extracted.branch, extracted.confidence, Date.now() - started);
      if (this.mode === 'shadow') return this.finish(request, threshold, request.fallback, false, 'shadow', response, extracted.branch, extracted.confidence, Date.now() - started);
      if (isVerificationTriage(request.gate)) return this.finish(request, threshold, request.fallback, false, 'advisory', response, extracted.branch, extracted.confidence, Date.now() - started);
      return this.finish(request, threshold, extracted.branch!, true, 'applied', response, extracted.branch, extracted.confidence, Date.now() - started);
    } catch (error) {
      const notReady = error instanceof DecisionNotReadyError;
      if (!notReady) this.failures += 1;
      const reason = timer.signal.aborted ? 'timeout' : notReady ? 'not-ready' : error instanceof DecisionValidationError ? 'invalid' : 'error';
      return this.finish(request, threshold, request.fallback, false, reason, undefined, undefined, undefined, Date.now() - started);
    } finally {
      timer.dispose();
    }
  }

  private finish(
    request: DecisionGateRequest,
    threshold: number,
    effectiveBranch: DecisionBranch,
    applied: boolean,
    reason: DecisionGateEvent['reason'],
    response?: DecisionResponse,
    proposedBranch?: DecisionBranch,
    confidence?: number,
    latencyMs = 0,
  ): DecisionGateResult {
    console.log(
      `[Laya Decision] 🏛️ Gate: ${request.gate} | Branch: ${effectiveBranch}${proposedBranch ? ` (prop: ${proposedBranch})` : ''} | Applied: ${applied} | Reason: ${reason} | Conf: ${confidence !== undefined ? confidence.toFixed(2) : 'N/A'} (thresh: ${threshold}) | Latency: ${latencyMs}ms`,
    );
    this.onEvent?.({ gate: request.gate, proposedBranch, effectiveBranch, confidence, threshold, latencyMs, model: response?.model, version: response?.version, applied, reason });
    return { effectiveBranch, proposedBranch, response, applied, reason };
  }

  public async unload(): Promise<void> {
    await this.client?.unload?.();
  }
}

export function sanitizeDecisionState(input: Record<string, unknown>, maxChars = 12_000): Record<string, unknown> {
  const sensitive = /password|passphrase|token|secret|credential|cookie|authorization|api[-_]?key/i;
  const scrub = (value: unknown, key = ''): unknown => {
    if (sensitive.test(key)) return '[REDACTED]';
    if (typeof value === 'string') return value.length > 2_000 ? `${value.slice(0, 2_000)}…` : value;
    if (Array.isArray(value)) return value.slice(0, 20).map((item) => scrub(item));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 40).map(([childKey, childValue]) => [childKey, scrub(childValue, childKey)]));
    }
    return value;
  };
  const sanitized = scrub(input) as Record<string, unknown>;
  const serialized = JSON.stringify(sanitized);
  if (serialized.length <= maxChars) return sanitized;
  return { truncated: true, state: serialized.slice(0, Math.max(0, maxChars - 32)) };
}

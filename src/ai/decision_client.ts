/** Typed, non-generative decision contract used by optional System-1 backends. */

export type DecisionMode = 'off' | 'shadow' | 'active';
export type DecisionPrimitive = 'choice' | 'score' | 'noul';

export interface ChoiceQuestion {
  type: 'choice';
  instructions: string;
  options: Record<string, string>;
}

export interface ScoreQuestion {
  type: 'score';
  instructions: string;
  criteria: string[];
}

export interface NoulQuestion {
  type: 'noul';
  instructions: string;
}

export type DecisionQuestion = ChoiceQuestion | ScoreQuestion | NoulQuestion;
export type DecisionQuestions = Record<string, DecisionQuestion>;

export interface ChoiceAnswer {
  type: 'choice';
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
}

export interface ScoreAnswer {
  type: 'score';
  score: number;
  distribution: number[];
  confidence: number;
}

export interface NoulAnswer {
  type: 'noul';
  noul: number;
  confidence: number;
}

export type DecisionAnswer = ChoiceAnswer | ScoreAnswer | NoulAnswer;

export interface DecisionRequest {
  state: string | Record<string, unknown>;
  questions: DecisionQuestions;
  /** Laya's current ONNX bundle is English-only; every operational instruction must declare English. */
  instructionLanguage: 'en';
  signal?: AbortSignal;
  gate: string;
}

export interface DecisionResponse {
  answers: Record<string, DecisionAnswer>;
  model: string;
  version: string;
  latencyMs: number;
  inputTokens?: number;
}

export interface DecisionClient {
  readonly model: string;
  readonly version: string;
  decide(request: DecisionRequest): Promise<DecisionResponse>;
  unload?(): Promise<void>;
}

export class DecisionValidationError extends Error {
  public readonly code = 'invalid-decision-response';

  constructor(message: string) {
    super(message);
    this.name = 'DecisionValidationError';
  }
}

/** The decision service is still warming; callers should use their normal fallback. */
export class DecisionNotReadyError extends Error {
  public readonly code = 'decision-service-not-ready';

  constructor(message: string) {
    super(message);
    this.name = 'DecisionNotReadyError';
  }
}

function isFiniteProbability(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function assertConfidence(value: unknown, key: string): asserts value is number {
  if (!isFiniteProbability(value)) {
    throw new DecisionValidationError(`Invalid confidence for answer "${key}"`);
  }
}

function validateChoiceAnswer(key: string, question: ChoiceQuestion, answer: ChoiceAnswer): void {
  if (!Object.prototype.hasOwnProperty.call(question.options, answer.choice)) {
    throw new DecisionValidationError(`Unknown choice "${answer.choice}" for answer "${key}"`);
  }
  assertConfidence(answer.confidence, key);
  const optionNames = Object.keys(question.options);
  const answerNames = Object.keys(answer.probabilities);
  if (optionNames.length !== answerNames.length || optionNames.some((option) => !answerNames.includes(option))) {
    throw new DecisionValidationError(`Choice probabilities do not match options for answer "${key}"`);
  }
  const sum = answerNames.reduce((total, option) => {
    const probability = answer.probabilities[option];
    if (!isFiniteProbability(probability)) {
      throw new DecisionValidationError(`Invalid probability for option "${option}" in answer "${key}"`);
    }
    return total + probability;
  }, 0);
  if (Math.abs(sum - 1) > 0.01) {
    throw new DecisionValidationError(`Probabilities must sum to one for answer "${key}"`);
  }
}

function validateScoreAnswer(key: string, question: ScoreQuestion, answer: ScoreAnswer): void {
  assertConfidence(answer.confidence, key);
  if (!Number.isFinite(answer.score) || !Array.isArray(answer.distribution) || answer.distribution.length !== question.criteria.length) {
    throw new DecisionValidationError(`Invalid score answer "${key}"`);
  }
  const sum = answer.distribution.reduce((total, probability) => {
    if (!isFiniteProbability(probability)) throw new DecisionValidationError(`Invalid score distribution for answer "${key}"`);
    return total + probability;
  }, 0);
  if (Math.abs(sum - 1) > 0.01) throw new DecisionValidationError(`Score distribution must sum to one for answer "${key}"`);
}

function validateNoulAnswer(key: string, answer: NoulAnswer): void {
  if (!isFiniteProbability(answer.noul)) throw new DecisionValidationError(`Invalid noul value for answer "${key}"`);
  assertConfidence(answer.confidence, key);
}

export function validateDecisionResponse(request: DecisionRequest, response: DecisionResponse): DecisionResponse {
  if (request.instructionLanguage !== 'en') {
    throw new DecisionValidationError('Laya decision instructions must be in English');
  }
  if (!response || typeof response !== 'object' || typeof response.model !== 'string' || typeof response.version !== 'string') {
    throw new DecisionValidationError('Decision response metadata is invalid');
  }
  if (!Number.isFinite(response.latencyMs) || response.latencyMs < 0) {
    throw new DecisionValidationError('Decision response latency is invalid');
  }
  if (!response.answers || typeof response.answers !== 'object') throw new DecisionValidationError('Decision answers are missing');
  const questionKeys = Object.keys(request.questions);
  if (questionKeys.length !== Object.keys(response.answers).length || questionKeys.some((key) => !(key in response.answers))) {
    throw new DecisionValidationError('Decision answers do not match questions');
  }
  for (const key of questionKeys) {
    const question = request.questions[key];
    const answer = response.answers[key];
    if (answer.type !== question.type) throw new DecisionValidationError(`Answer type mismatch for "${key}"`);
    if (answer.type === 'choice') validateChoiceAnswer(key, question as ChoiceQuestion, answer);
    else if (answer.type === 'score') validateScoreAnswer(key, question as ScoreQuestion, answer);
    else validateNoulAnswer(key, answer);
  }
  return response;
}

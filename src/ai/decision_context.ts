import { sanitizeDecisionState } from './decision_gate';
import type { DecisionGateName } from './decision_gate';

export const DECISION_CONTEXT_VERSION = 1;
export const DECISION_CONTEXT_MAX_CHARS = 12_000;

export interface DecisionContextInput {
  gate: DecisionGateName;
  goal?: string;
  currentStep?: number;
  proposedCommands?: Array<{ type: string; data?: Record<string, unknown> }>;
  plan?: Array<{ description: string; action: string; successCriteria: string }>;
  observation?: string;
  lastResult?: string;
  retries?: number;
  repetitions?: number;
  allowedBranches: readonly string[];
}

export interface DecisionContext {
  version: number;
  gate: DecisionGateName;
  state: Record<string, unknown>;
  allowedBranches: readonly string[];
}

export function buildDecisionContext(input: DecisionContextInput): DecisionContext {
  return {
    version: DECISION_CONTEXT_VERSION,
    gate: input.gate,
    state: sanitizeDecisionState({
      goal: input.goal?.slice(0, 800),
      currentStep: input.currentStep,
      proposedCommands: input.proposedCommands?.slice(0, 10),
      plan: input.plan?.slice(0, 5),
      observation: input.observation?.slice(0, 1_500),
      lastResult: input.lastResult?.slice(0, 500),
      retries: input.retries,
      repetitions: input.repetitions,
    }, DECISION_CONTEXT_MAX_CHARS),
    allowedBranches: [...input.allowedBranches],
  };
}

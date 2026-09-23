import type { ActionCommand } from './action_agent';

export type AgentLoopPhase = 'context' | 'decision' | 'validation' | 'authorization' | 'execution' | 'observation' | 'compaction' | 'complete';
export type ToolResultStatus = 'success' | 'failed' | 'inconclusive' | 'denied' | 'cancelled';

export interface ToolEvidence {
  kind: 'url' | 'dom' | 'cdp' | 'visual' | 'text' | 'none';
  detail: string;
  value?: unknown;
}

export interface ToolResult {
  id: string;
  command: ActionCommand;
  status: ToolResultStatus;
  attempt: number;
  startedAt: number;
  finishedAt: number;
  error?: string;
  evidence?: ToolEvidence[];
}

export interface SpecStep {
  id: string;
  description: string;
  action: string;
  type?: 'action' | 'verify' | 'observe';
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  successCriteria: string;
  result?: string;
}

export function replanRemainingSteps(
  currentSteps: SpecStep[],
  completedCount: number,
  newRemainingSteps: SpecStep[]
): SpecStep[] {
  const completed = currentSteps.slice(0, completedCount);
  const reindexed = newRemainingSteps.map((step, idx) => ({
    ...step,
    id: String(completedCount + idx + 1),
    status: (step.status || 'pending') as 'pending' | 'in_progress' | 'completed' | 'failed',
  }));
  return [...completed, ...reindexed];
}

export interface AgentExecutionSpec {
  goal?: string;
  steps: SpecStep[];
  currentStepIndex: number;
}

export interface ChecklistStore {
  save(sessionId: string, spec: AgentExecutionSpec): void;
  load(sessionId: string): AgentExecutionSpec | null;
  clear(sessionId: string): void;
}

export class MemoryChecklistStore implements ChecklistStore {
  private readonly specs = new Map<string, AgentExecutionSpec>();

  public save(sessionId: string, spec: AgentExecutionSpec): void {
    this.specs.set(sessionId, JSON.parse(JSON.stringify(spec)));
  }

  public load(sessionId: string): AgentExecutionSpec | null {
    const found = this.specs.get(sessionId);
    return found ? JSON.parse(JSON.stringify(found)) : null;
  }

  public clear(sessionId: string): void {
    this.specs.delete(sessionId);
  }
}

export class SqliteChecklistStore implements ChecklistStore {
  private db: any = null;
  private readonly memoryFallback = new MemoryChecklistStore();

  constructor(dbPath?: string) {
    try {
      const Database = require('better-sqlite3');
      let targetPath = dbPath;
      if (!targetPath) {
        try {
          const { app } = require('electron');
          if (app?.getPath) {
            const path = require('path');
            const fs = require('fs');
            const userData = app.getPath('userData');
            if (userData) {
              targetPath = path.join(userData, 'agent_checklist.sqlite');
              const dir = path.dirname(targetPath);
              if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
              }
            }
          }
        } catch {
          // Electron not initialized or running in test/cli
        }
      }
      if (!targetPath) {
        targetPath = ':memory:';
      }
      this.db = new Database(targetPath);
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS agent_checklists (
          session_id TEXT PRIMARY KEY,
          goal TEXT,
          current_step_index INTEGER,
          steps_json TEXT,
          updated_at INTEGER
        )
      `);
    } catch {
      // Graceful fallback to memory store
      this.db = null;
    }
  }

  public save(sessionId: string, spec: AgentExecutionSpec): void {
    if (!this.db) {
      this.memoryFallback.save(sessionId, spec);
      return;
    }
    try {
      const stmt = this.db.prepare(`
        INSERT INTO agent_checklists (session_id, goal, current_step_index, steps_json, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          goal = excluded.goal,
          current_step_index = excluded.current_step_index,
          steps_json = excluded.steps_json,
          updated_at = excluded.updated_at
      `);
      stmt.run(sessionId, spec.goal || '', spec.currentStepIndex, JSON.stringify(spec.steps), Date.now());
    } catch {
      this.memoryFallback.save(sessionId, spec);
    }
  }

  public load(sessionId: string): AgentExecutionSpec | null {
    if (!this.db) {
      return this.memoryFallback.load(sessionId);
    }
    try {
      const stmt = this.db.prepare('SELECT goal, current_step_index, steps_json FROM agent_checklists WHERE session_id = ?');
      const row = stmt.get(sessionId) as { goal: string; current_step_index: number; steps_json: string } | undefined;
      if (!row) {
        return this.memoryFallback.load(sessionId);
      }
      return {
        goal: row.goal,
        currentStepIndex: row.current_step_index,
        steps: JSON.parse(row.steps_json),
      };
    } catch {
      return this.memoryFallback.load(sessionId);
    }
  }

  public clear(sessionId: string): void {
    if (this.db) {
      try {
        const stmt = this.db.prepare('DELETE FROM agent_checklists WHERE session_id = ?');
        stmt.run(sessionId);
      } catch {
        // ignore
      }
    }
    this.memoryFallback.clear(sessionId);
  }
}

export const defaultChecklistStore = new SqliteChecklistStore();

export interface AgentLoopLimits {
  maxRounds: number;
  maxRetriesPerCommand: number;
  maxCommandsPerRound: number;
  maxTotalMs: number;
  maxContextChars: number;
}

export const DEFAULT_AGENT_LOOP_LIMITS: AgentLoopLimits = {
  maxRounds: 25,
  maxRetriesPerCommand: 2,
  maxCommandsPerRound: 1, // ReAct atômico: 1 comando por rodada
  maxTotalMs: 180_000,
  // Operational approximation: 4 characters per token. Providers still
  // enforce their own exact tokenizer/window limits.
  maxContextChars: 480_000,
};

export interface AgentLoopState {
  phase: AgentLoopPhase;
  round: number;
  completedSteps: number;
  planSteps: number;
  results: ToolResult[];
  terminal: boolean;
  terminalReason?: string;
  startedAt: number;
  limits: AgentLoopLimits;
  spec?: AgentExecutionSpec;
}

export interface StepProgressState {
  completedSteps: number;
  pendingStep: number;
  planSteps: number;
  corrections: number;
  lastEvidence?: ToolEvidence[];
}

export function reconcileStepProgress(input: {
  state: StepProgressState;
  modelStep?: number;
  planSteps: number;
  execution: ToolResult[];
}): StepProgressState {
  const hasResults = input.execution.length > 0;
  const noFailures = input.execution.every(
    (result) => result.status === 'success' || result.status === 'inconclusive'
  );
  const confirmed = hasResults && noFailures;
  const completedSteps = confirmed
    ? Math.min(input.planSteps, input.state.completedSteps + 1)
    : input.state.completedSteps;
  return {
    ...input.state,
    completedSteps,
    planSteps: input.planSteps,
    pendingStep: Math.min(input.planSteps, completedSteps + 1),
    corrections: input.modelStep !== undefined && input.modelStep <= input.state.completedSteps
      ? input.state.corrections + 1
      : input.state.corrections,
    lastEvidence: input.execution.flatMap((result) => result.evidence ?? []),
  };
}

export type AgentLoopEvent =
  | { type: 'phase'; phase: AgentLoopPhase; round: number }
  | { type: 'commandStart'; command: ActionCommand; index: number; total: number; attempt: number }
  | { type: 'commandResult'; result: ToolResult }
  | { type: 'retry'; reason: string; attempt: number }
  | { type: 'permission'; requestId: string; command: ActionCommand; risk: string }
  | { type: 'compacted'; before: number; after: number }
  | { type: 'complete'; success: boolean; reason?: string };

export function createAgentLoopState(limits: Partial<AgentLoopLimits> = {}): AgentLoopState {
  return {
    phase: 'context',
    round: 0,
    completedSteps: 0,
    planSteps: 0,
    results: [],
    terminal: false,
    startedAt: Date.now(),
    limits: { ...DEFAULT_AGENT_LOOP_LIMITS, ...limits },
  };
}

export function canContinue(state: AgentLoopState): boolean {
  return !state.terminal && state.round < state.limits.maxRounds &&
    Date.now() - state.startedAt < state.limits.maxTotalMs;
}

export function finishLoop(state: AgentLoopState, reason?: string): void {
  state.terminal = true;
  state.phase = 'complete';
  state.terminalReason = reason;
}

export function compactContext(input: string, maxChars: number): { text: string; compacted: boolean; before: number; after: number } {
  if (input.length <= maxChars) return { text: input, compacted: false, before: input.length, after: input.length };
  const marker = '\n[contexto antigo compactado]\n';
  const available = Math.max(0, maxChars - marker.length);
  const prefixLength = Math.min(available, Math.max(6, Math.floor(available * 0.35)));
  const prefix = input.slice(0, prefixLength);
  const suffix = input.slice(-Math.max(0, available - prefix.length));
  const text = `${prefix}${marker}${suffix}`;
  return { text, compacted: true, before: input.length, after: text.length };
}

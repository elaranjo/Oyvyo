import type { ModelClient } from './model_client';
import type { AgentActionIntent } from '../agents/action_types';

export const FAST_ACTIONS = ['click', 'type', 'scroll', 'navigate', 'visual_ground', 'key', 'select', 'back', 'wait', 'finish'] as const;
export interface FastActionPayload {
  thought: string;
  action: typeof FAST_ACTIONS[number];
  target_id?: number | null;
  value?: string | null;
}
export interface FastActionLoopResult {
  command: FastActionPayload;
  latencyMs: number;
  validationSuccess: boolean;
  retries: number;
  error?: string;
}
export const FAST_ACTION_SCHEMA = {
  oneOf: FAST_ACTIONS.map(action => ({
    type: 'object', properties: {
      thought: { type: 'string' }, action: { const: action },
      target_id: ['click', 'type', 'select'].includes(action) ? { type: 'integer', minimum: 1 } : { type: 'null' },
      value: ['click', 'back', 'wait'].includes(action) ? { type: 'null' } : { type: 'string' },
    }, required: ['thought', 'action', 'target_id', 'value'], additionalProperties: false,
  })),
};
export function toAgentAction(payload: FastActionPayload): AgentActionIntent {
  return { actionId: `${Date.now()}-${Math.random().toString(36).slice(2)}`, actionType: payload.action,
    targetId: payload.target_id ?? undefined, value: payload.value ?? undefined, thought: payload.thought };
}

export class FastActionLoop {
  public buildFastPrompt(instruction: string, domSummary: string): string {
    return `You are a browser automation agent. Output only JSON.
Actions: click, type, select, key, scroll, navigate, back, wait, visual_ground, finish.
click/type/select need the CURRENT target_id. type/select/key/navigate/scroll need value.
If the goal is already achieved, finish with value = an EXACT quote of current page text proving success.
Do not copy the goal as evidence. Do not repeat successful actions. Pick autocomplete options after typing; click calendar dates.
TASK:
${instruction}
OBSERVATION:
${domSummary}
Choose the next action using only this observation.`;
  }

  public async executeStep(client: ModelClient, model: string, instruction: string, domSummary: string,
    maxRetries = 2, validate?: (action: AgentActionIntent) => void): Promise<FastActionLoopResult> {
    const start = Date.now();
    const prompt = this.buildFastPrompt(instruction, domSummary);
    let error = '';
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const result = await client.chat({ model,
          messages: [{ role: 'user', content: prompt + (error ? `\nPrevious output rejected: ${error}. Correct it.` : '') }],
          options: { temperature: 0, max_tokens: 256 }, format: 'json', schema: FAST_ACTION_SCHEMA });
        const parsed = JSON.parse(result.response.match(/\{[\s\S]*\}/)?.[0] ?? result.response) as FastActionPayload;
        if (!FAST_ACTIONS.includes(parsed.action) || typeof parsed.thought !== 'string') throw new Error('Invalid action or thought');
        if (parsed.target_id != null && (!Number.isInteger(parsed.target_id) || parsed.target_id <= 0)) throw new Error('Invalid target_id');
        if (['click', 'type', 'select'].includes(parsed.action) && parsed.target_id == null) throw new Error('Action requires a current target_id');
        if (parsed.value != null && typeof parsed.value !== 'string') throw new Error('value must be a string');
        if (['type', 'select', 'key', 'navigate', 'visual_ground', 'finish'].includes(parsed.action) && !parsed.value?.trim()) throw new Error('Action requires value');
        validate?.(toAgentAction(parsed));
        return { command: parsed, validationSuccess: true, retries: attempt, latencyMs: Date.now() - start };
      } catch (err) { error = err instanceof Error ? err.message : String(err); }
    }
    return { command: { action: 'finish', thought: 'Invalid action' }, validationSuccess: false,
      retries: maxRetries, latencyMs: Date.now() - start, error };
  }
}

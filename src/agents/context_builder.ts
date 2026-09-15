import { compactContext } from './agent_loop_runtime';

export interface ContextMessage { role: 'user' | 'assistant'; content: string }
export interface ContextInput {
  system: string;
  history: ContextMessage[];
  page: string;
  results?: unknown[];
  maxChars?: number;
}

export interface BuiltContext { text: string; compacted: boolean; before: number; after: number }

export function buildAgentContext(input: ContextInput): BuiltContext {
  const history = input.history.map((message) => `${message.role === 'user' ? 'User' : 'Assistant'}: ${message.content}`).join('\n');
  const results = input.results?.length ? `\nTool results:\n${JSON.stringify(input.results)}` : '';
  const raw = `${input.system}\n\n${history}\n\n${input.page}${results}\n\nAssistant:`;
  const bounded = compactContext(raw, input.maxChars ?? 480_000);
  return { text: bounded.text, compacted: bounded.compacted, before: bounded.before, after: bounded.after };
}

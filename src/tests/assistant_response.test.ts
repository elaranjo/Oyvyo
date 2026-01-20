import { describe, expect, it, vi } from 'vitest';
import {
  parseAgentResponse,
  runAssistantInteraction,
  buildSystemPrompt,
  type AssistantExecutionDeps,
} from '../ai/assistant_response';
import type { OllamaClient } from '../ai/ollama_client';
import type { ActionAgent, ActionCommand } from '../agents/action_agent';

const createDeps = () => {
  const execute = vi.fn(async (command: ActionCommand) => {
    void command;
    return undefined;
  });
  const interpret = vi.fn(async (message: string) => {
    void message;
    return null;
  });
  const logs: Record<string, unknown>[] = [];

  const actionAgent: Pick<ActionAgent, 'execute' | 'interpret'> = {
    execute: async (command) => {
      await execute(command);
    },
    interpret: async (message) => interpret(message),
  };

  const deps: AssistantExecutionDeps = {
    actionAgent,
    log: (entry) => {
      logs.push(entry);
    },
  };

  return { deps, execute, interpret, logs };
};

describe('assistant_response helpers', () => {
  it('parses structured response and executes commands', async () => {
    const mockClient = {
      chat: vi.fn(async () => ({
        response: JSON.stringify({
          reply: 'Vamos lá!',
          commands: [
            {
              type: 'click',
              data: { button: 'left', x: 10, y: 20 },
            },
          ],
        }),
      })),
    };
    const { deps, execute, interpret, logs } = createDeps();

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'test prompt',
      model: 'test-model',
      deps,
    });

    expect(result.mode).toBe('parsed');
    expect(result.reply).toBe('Vamos lá!');
    expect(result.parsed?.commands).toHaveLength(1);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(interpret).not.toHaveBeenCalled();
    expect(logs.some((entry) => entry.event === 'command-executed')).toBe(true);
  });

  it('fails when JSON is invalid and no fallback exists', async () => {
    const mockClient = {
      chat: vi.fn(async () => ({ response: 'Clique no botão pesquisar' })),
    };
    const { deps, execute, interpret } = createDeps();

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'test prompt',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(false);
    expect(result.mode).not.toBe('fallback');
    expect(execute).not.toHaveBeenCalled();
  });

  it('handles valid JSON without commands', async () => {
    const payload = {
      reply: 'Tudo certo, aguardando.',
      commands: [],
    };
    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(payload) })),
    };
    const { deps, execute, interpret } = createDeps();

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'test prompt',
      model: 'test-model',
      deps,
    });

    expect(result.reply).toBe(payload.reply);
    expect(execute).not.toHaveBeenCalled();
    expect(interpret).not.toHaveBeenCalled();
  });

  it('buildSystemPrompt includes schema examples', () => {
    const prompt = buildSystemPrompt();
    expect(prompt).toContain('Output strictly minified JSON');
    expect(prompt).toContain('Example 1');
    expect(prompt).toContain('commands":[]');
  });

  it('parseAgentResponse returns null for malformed payload', () => {
    expect(parseAgentResponse('not json')).toBeNull();

    const invalidCommands = JSON.stringify({ reply: 'oi', commands: [{}] });
    expect(parseAgentResponse(invalidCommands)?.commands).toHaveLength(0);
  });
});

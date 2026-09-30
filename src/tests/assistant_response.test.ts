import { describe, expect, it, vi } from 'vitest';
import {
  parseAgentResponse,
  runAssistantInteraction,
  buildSystemPrompt,
  fetchScrollMetrics,
  formatScrollStateBlock,
  type AssistantExecutionDeps,
} from '../ai/assistant_response';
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
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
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
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps, execute } = createDeps();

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

  it('does not execute a command denied by authorization', async () => {
    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify({ reply: 'não', commands: [{ type: 'navigate', data: { url: 'https://example.com' } }] }) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps, execute, logs } = createDeps();
    deps.authorizeCommand = async () => ({ allowed: false, reason: 'negado pelo teste' });
    const result = await runAssistantInteraction({ ollamaClient: mockClient, prompt: 'test', model: 'test', deps });
    expect(execute).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(logs.some((entry) => entry.event === 'command-denied')).toBe(true);
    expect(mockClient.chat).toHaveBeenCalledTimes(1);
  });

  it('stops before the provider when the interaction is cancelled', async () => {
    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify({ reply: 'não', commands: [] }) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps } = createDeps();
    deps.isCancelled = () => true;
    const result = await runAssistantInteraction({ ollamaClient: mockClient, prompt: 'test', model: 'test', deps });
    expect(mockClient.chat).not.toHaveBeenCalled();
    expect(result.mode).toBe('aborted');
    expect(result.success).toBe(false);
  });

  it('does not execute or reconnect after cancellation between commands', async () => {
    const mockClient = {
      chat: vi.fn(async () => ({
        response: JSON.stringify({
          reply: 'executando',
          commands: [
            { type: 'keyPress', data: { key: 'Tab' } },
            { type: 'keyPress', data: { key: 'Enter' } },
          ],
        }),
      })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps, execute } = createDeps();
    let cancelled = false;
    const evaluate = vi.fn(async (expression: string) => expression === 'document.readyState' ? 'complete' : 'https://example.com');
    const stopPageStateWatcher = vi.fn(async () => undefined);
    let evaluateCallsAtAbort = 0;
    execute.mockImplementationOnce(async () => {
      evaluateCallsAtAbort = evaluate.mock.calls.length;
      cancelled = true;
    });
    deps.isCancelled = () => cancelled;
    deps.browserManager = { evaluate: evaluate as any, stopPageStateWatcher };

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'test',
      model: 'test-model',
      deps,
    });

    expect(result.mode).toBe('aborted');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(evaluate).toHaveBeenCalledTimes(evaluateCallsAtAbort);
    expect(stopPageStateWatcher).not.toHaveBeenCalled();
  });

  it('handles valid JSON without commands', async () => {
    const payload = {
      reply: 'Tudo certo, aguardando.',
      commands: [],
    };
    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(payload) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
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

  it('parseAgentResponse returns null for malformed payload without valid reply', () => {
    expect(parseAgentResponse('not json')).toBeNull();

    const invalidCommands = JSON.stringify({ reply: 'oi', commands: [{}] });
    expect(parseAgentResponse(invalidCommands)?.commands).toHaveLength(0);
  });

  it('parses JSON with markdown fences, unescaped newlines, and trailing commas', () => {
    const rawWithNewlines = '```json\n{\n  "reply": "Escrevendo publicação...",\n  "mode": "execute_plan",\n  "currentStep": 1,\n  "commands": [\n    {\n      "type": "replaceText",\n      "data": {\n        "text": "Primeira linha do post\nSegunda linha do post\n#tech",\n        "submit": false,\n      },\n    },\n  ],\n}\n```';
    const parsed = parseAgentResponse(rawWithNewlines);
    expect(parsed).not.toBeNull();
    expect(parsed?.reply).toBe('Escrevendo publicação...');
    expect(parsed?.commands).toHaveLength(1);
    expect((parsed?.commands[0]?.data as any)?.text).toContain('Primeira linha do post\nSegunda linha do post');
  });

  it('parses JSON wrapped in conversational text', () => {
    const rawConversational = 'Aqui está a resposta estruturada:\n{"reply":"Pronto para postar","mode":"analyze","commands":[]}\nEspero que ajude!';
    const parsed = parseAgentResponse(rawConversational);
    expect(parsed).not.toBeNull();
    expect(parsed?.reply).toBe('Pronto para postar');
    expect(parsed?.commands).toHaveLength(0);
  });

  it('parses sceneDescription and targetElement from model response', () => {
    const raw = JSON.stringify({
      reply: 'Clicando no botão',
      sceneDescription: 'Página inicial do LinkedIn com feed de postagens e cabeçalho',
      targetElement: 'Botão "Começar publicação" na parte superior central',
      commands: [{ type: 'click', data: { x: 450, y: 170 } }],
      plan: [],
    });
    const parsed = parseAgentResponse(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.sceneDescription).toBe('Página inicial do LinkedIn com feed de postagens e cabeçalho');
    expect(parsed?.targetElement).toBe('Botão "Começar publicação" na parte superior central');
  });

  it('aborts a multi-step plan when the model repeats currentStep (no infinite loop)', async () => {
    // The model keeps returning the SAME 2-step plan with currentStep=1 (1-based),
    // which used to cause an infinite loop (the agent re-executed step 1 forever).
    const stalePayload = JSON.stringify({
      reply: 'Pesquisando',
      plan: [
        {
          id: '1',
          description: 'Digitar termo',
          action: 'type',
          status: 'pending',
          successCriteria: 'Resultados exibidos',
        },
        {
          id: '2',
          description: 'Clicar resultado',
          action: 'clickId',
          status: 'pending',
          successCriteria: 'Página aberta',
        },
      ],
      currentStep: 1,
      mode: 'execute_plan',
      commands: [{ type: 'type', data: { text: 'carnotauros', submit: true } }],
    });

    const mockClient = {
      chat: vi.fn(async () => ({ response: stalePayload })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps, execute } = createDeps();

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'test prompt',
      model: 'test-model',
      deps,
    });

    // Must not loop forever re-typing step 1. It should abort after REPEAT_LIMIT.
    expect(result.success).toBe(false);
    // REPEAT_LIMIT=2: step 1 executed once, then 2 repeats detected → stops.
    expect(execute).toHaveBeenCalledTimes(1);
    expect(result.reply).toContain('não conseguiu avançar');
  });

  it('advances a search-to-result-to-summary plan without repeating the search', async () => {
    const responses = [
      { reply: 'Pesquisando coalas', currentStep: 1, mode: 'execute_plan', plan: [
        { id: '1', description: 'Pesquisar', action: 'type', status: 'pending', successCriteria: 'Resultados exibidos' },
        { id: '2', description: 'Abrir terceiro resultado', action: 'clickId', status: 'pending', successCriteria: 'Artigo aberto' },
        { id: '3', description: 'Resumir', action: 'summarize', status: 'pending', successCriteria: 'Resumo entregue' },
      ], commands: [{ type: 'type', data: { id: 11, text: 'coalas', submit: true } }] },
      { reply: 'Abrindo o terceiro resultado', currentStep: 2, mode: 'execute_plan', plan: [
        { id: '1', description: 'Pesquisar', action: 'type', status: 'success', successCriteria: 'Resultados exibidos' },
        { id: '2', description: 'Abrir terceiro resultado', action: 'clickId', status: 'pending', successCriteria: 'Artigo aberto' },
        { id: '3', description: 'Resumir', action: 'summarize', status: 'pending', successCriteria: 'Resumo entregue' },
      ], commands: [{ type: 'clickId', data: { id: 31 } }] },
      { reply: 'Coalas vivem em árvores e se alimentam principalmente de folhas de eucalipto.', currentStep: 3, mode: 'execute_plan', plan: [
        { id: '1', description: 'Pesquisar', action: 'type', status: 'success', successCriteria: 'Resultados exibidos' },
        { id: '2', description: 'Abrir terceiro resultado', action: 'clickId', status: 'success', successCriteria: 'Artigo aberto' },
        { id: '3', description: 'Resumir', action: 'summarize', status: 'pending', successCriteria: 'Resumo entregue' },
      ], commands: [] },
    ];
    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(responses.shift()) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps, execute } = createDeps();
    const result = await runAssistantInteraction({ ollamaClient: mockClient, prompt: 'pesquise sobre coalas', model: 'test-model', deps });
    expect(result.success).toBe(true);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0][0].type).toBe('type');
    expect(execute.mock.calls[1][0].type).toBe('clickId');
    expect(result.reply).toContain('Coalas vivem');
  });

  it('does not confuse semantic page references with executable visual markers after a stale click', async () => {
    const responses = [
      { reply: 'Abrindo o terceiro resultado', plan: [{ id: '1', description: 'Abrir resultado', action: 'clickId', status: 'pending', successCriteria: 'Página aberta' }], currentStep: 1, mode: 'execute_plan', commands: [{ type: 'clickId', data: { id: 88 } }] },
      { reply: 'Resultado aberto', plan: [{ id: '1', description: 'Abrir resultado', action: 'clickId', status: 'success', successCriteria: 'Página aberta' }], currentStep: 1, mode: 'execute_plan', commands: [{ type: 'clickId', data: { id: 3 } }] },
    ];
    let responseIndex = 0;
    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(responses[Math.min(responseIndex++, responses.length - 1)]) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps } = createDeps();
    let snapshotCalls = 0;
    deps.browserManager = {
      evaluate: vi.fn(async (expression: string) => {
        if (expression.includes('window.location.href')) return 'https://google.test/search?q=coalas';
        if (expression.includes('document.readyState')) return 'complete';
        if (expression.includes('nodeCount')) {
          snapshotCalls += 1;
          return { nodeCount: 50, activeTag: 'A', bodyTextLength: 100 + snapshotCalls };
        }
        return undefined;
      }) as any,
    };
    deps.actionAgent = {
      execute: vi.fn(async (command: ActionCommand) => {
        if (command.type === 'clickId' && command.data.id === 88) throw new Error('Visual element ID 88 is no longer available');
      }),
      interpret: vi.fn(async () => null),
    };
    const localModels = {
      analyzePageContent: vi.fn(async () => ({
        description: 'A visão mencionou o marcador [88], mas isso não é um alvo atual.',
        elements: [{ id: 3, type: 'A', text: 'Biologia Net' }],
      })),
    };

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'Abra o terceiro resultado.',
      model: 'test-model',
      deps,
      localModels: localModels as never,
    });

    const retryPrompt = String((mockClient.chat.mock.calls as any[])[1]?.[0]?.messages?.[0]?.content ?? '');
    expect(result.success).toBe(true);
    expect(retryPrompt).toContain('[ID 3] controle "Biologia Net"');
    expect(retryPrompt).not.toContain('ref 88');
    expect(retryPrompt).not.toContain('marcador [88]');
  });

  it('aborts (does not report success) when a pending plan returns empty commands mid-plan', async () => {
    // Model claims it will act but returns commands:[] for a NON-final pending
    // step (there are still steps after it), WITHOUT advancing currentStep —
    // the "said it'd act, did nothing" bug. A final step with commands:[] is
    // legitimate (the result is in the reply), but a mid-plan empty is a failure.
    const emptyPayload = JSON.stringify({
      reply: 'Vou clicar no resultado',
      plan: [
        {
          id: '1',
          description: 'Clicar resultado',
          action: 'clickId',
          status: 'pending',
          successCriteria: 'Página aberta',
        },
        {
          id: '2',
          description: 'Resumir',
          action: 'summarize',
          status: 'pending',
          successCriteria: 'Resumo entregue',
        },
      ],
      currentStep: 0,
      mode: 'execute_plan',
      commands: [],
    });

    const mockClient = {
      chat: vi.fn(async () => ({ response: emptyPayload })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps, execute } = createDeps();

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'test prompt',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(false);
    expect(result.reply).toContain('não retornou comandos');
    expect(execute).not.toHaveBeenCalled();
  });

  it('executes a single-step plan once and returns success without re-querying', async () => {
    const payload = JSON.stringify({
      reply: 'Abrindo',
      plan: [
        {
          id: '1',
          description: 'Navegar',
          action: 'navigate',
          status: 'pending',
          successCriteria: 'URL correta',
        },
      ],
      mode: 'execute_plan',
      currentStep: 1,
      commands: [{ type: 'navigate', data: { url: 'https://example.com' } }],
    });

    const mockClient = {
      chat: vi.fn(async () => ({ response: payload })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps, execute } = createDeps();

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'test prompt',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(mockClient.chat).toHaveBeenCalledTimes(1);
  });

  it('accepts a deliberately commandless final step and delivers its reply', async () => {
    // Plano de 4 passos: 3 com comandos + o 4º é "faça um resumo" (sem comandos;
    // o resultado está no reply). O modelo sinaliza explicitamente currentStep=4
    // com commands:[]. Sem esse caso, o resumo nunca era entregue.
    const navigationPayload = JSON.stringify({
      reply: 'Navegando',
      plan: [
        { id: '1', description: 'Voltar ao Google', action: 'navigate', status: 'pending', successCriteria: 'Google aberto' },
        { id: '2', description: 'Pesquisar', action: 'type', status: 'pending', successCriteria: 'Resultados exibidos' },
        { id: '3', description: 'Clicar 3º resultado', action: 'clickId', status: 'pending', successCriteria: 'Página aberta' },
        { id: '4', description: 'Resumir o conteúdo', action: 'resumo', status: 'pending', successCriteria: 'Resumo entregue' },
      ],
      currentStep: 1,
      mode: 'execute_plan',
      commands: [{ type: 'navigate', data: { url: 'https://google.com' } }],
    });
    const searchPayload = JSON.stringify({
      reply: 'Pesquisando',
      plan: [
        { id: '1', description: 'Voltar ao Google', action: 'navigate', status: 'success', successCriteria: 'Google aberto' },
        { id: '2', description: 'Pesquisar', action: 'type', status: 'pending', successCriteria: 'Resultados exibidos' },
        { id: '3', description: 'Clicar 3º resultado', action: 'clickId', status: 'pending', successCriteria: 'Página aberta' },
        { id: '4', description: 'Resumir o conteúdo', action: 'resumo', status: 'pending', successCriteria: 'Resumo entregue' },
      ],
      currentStep: 2,
      mode: 'execute_plan',
      commands: [{ type: 'type', data: { text: 'carnotauro', submit: true } }],
    });
    const clickPayload = JSON.stringify({
      reply: 'Abrindo o resultado',
      plan: [
        { id: '1', description: 'Voltar ao Google', action: 'navigate', status: 'success', successCriteria: 'Google aberto' },
        { id: '2', description: 'Pesquisar', action: 'type', status: 'success', successCriteria: 'Resultados exibidos' },
        { id: '3', description: 'Clicar 3º resultado', action: 'clickId', status: 'pending', successCriteria: 'Página aberta' },
        { id: '4', description: 'Fazer resumo', action: 'resumo', status: 'pending', successCriteria: 'Resumo entregue' },
      ],
      currentStep: 3,
      mode: 'execute_plan',
      commands: [{ type: 'clickId', data: { id: 7 } }],
    });
    const summaryPayload = JSON.stringify({
      reply: 'Resumo: o carnotauro foi um dinossauro carnívoro do Cretáceo.',
      plan: [
        { id: '1', description: 'Voltar', action: 'navigate', status: 'success', successCriteria: 'ok' },
        { id: '2', description: 'Pesquisar', action: 'type', status: 'success', successCriteria: 'ok' },
        { id: '3', description: 'Clicar 3º', action: 'clickId', status: 'success', successCriteria: 'ok' },
        { id: '4', description: 'Resumir', action: 'resumo', status: 'success', successCriteria: 'ok' },
      ],
      currentStep: 4,
      mode: 'execute_plan',
      commands: [],
    });

    const mockClient = {
      chat: vi.fn()
        .mockResolvedValueOnce({ response: navigationPayload })
        .mockResolvedValueOnce({ response: searchPayload })
        .mockResolvedValueOnce({ response: clickPayload })
        .mockResolvedValueOnce({ response: summaryPayload }),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps, execute } = createDeps();

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'test prompt',
      model: 'test-model',
      deps,
      localModels: undefined,
    });

    expect(result.success).toBe(true);
    expect(result.reply).toContain('Resumo');
    // 3 steps with commands executed; the 4th (summary) needs no commands.
    expect(execute).toHaveBeenCalledTimes(3);
    expect(mockClient.chat).toHaveBeenCalledTimes(4);
  });

  it('marks submit verification as failed when neither URL changes nor DOM mutates', async () => {
    const payload = JSON.stringify({
      reply: 'Pesquisando',
      commands: [{ type: 'type', data: { text: 'termo', submit: true } }],
    });

    const mockClient = {
      chat: vi.fn(async () => ({ response: payload })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps } = createDeps();
    deps.navigationTimeoutMs = 200;
    // browserManager que mantém mesma URL e mesmo snapshot de nós
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('window.location.href')) return 'https://example.com/search?q=old';
        if (expr.includes('document.readyState')) return 'complete';
        if (expr.includes('nodeCount')) return { nodeCount: 50 };
        return undefined;
      }) as any,
    };

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'test prompt',
      model: 'test-model',
      deps,
    });

    // Como o submit não gerou navegação nem mutação, a verificação deve falhar e não mascarar como sucesso
    expect(result.success).toBe(false);
    expect(result.execution[0].verification?.outcome).toBe('inconclusive');
  });

  it('keeps a successful submit verified when navigation changes the URL', async () => {
    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify({ reply: 'Busca enviada', commands: [{ type: 'type', data: { text: 'coalas', submit: true } }] }) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps } = createDeps();
    let hrefCalls = 0;
    deps.navigationTimeoutMs = 50;
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('window.location.href')) return hrefCalls++ === 0 ? 'https://google.com' : 'https://google.com/search?q=coalas';
        if (expr.includes('document.readyState')) return 'complete';
        return { nodeCount: 50 };
      }) as any,
    };
    const result = await runAssistantInteraction({ ollamaClient: mockClient, prompt: 'buscar', model: 'test', deps });
    expect(result.success).toBe(true);
    expect(result.execution[0].verification?.outcome).toBe('passed');
  });

  it('marks submit verification as passed when DOM mutation occurs in SPA without URL change', async () => {
    const payload = JSON.stringify({
      reply: 'Pesquisando no SPA',
      commands: [{ type: 'type', data: { text: 'termo', submit: true } }],
    });

    const mockClient = {
      chat: vi.fn(async () => ({ response: payload })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    let callCount = 0;
    const { deps } = createDeps();
    deps.navigationTimeoutMs = 200;
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('window.location.href')) return 'https://example.com/spa-app';
        if (expr.includes('document.readyState')) return 'complete';
        if (expr.includes('nodeCount')) {
          callCount++;
          // Primeiro snapshot: 50 nós, após o submit: 65 nós (mutação de DOM)
          return { nodeCount: callCount === 1 ? 50 : 65 };
        }
        return undefined;
      }) as any,
    };

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'test prompt',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(true);
    expect(result.execution[0].verification?.outcome).toBe('passed');
    expect(result.execution[0].verification?.detail).toContain('SPA');
  });

  it('retries a command whose execution succeeded but verification failed', async () => {
    const responses = [
      { reply: 'Tentando', commands: [{ type: 'type', data: { text: 'termo', submit: true } }], plan: [
        { id: '1', description: 'Pesquisar', action: 'type', status: 'pending', successCriteria: 'Resultados' },
        { id: '2', description: 'Continuar', action: 'clickId', status: 'pending', successCriteria: 'Página aberta' },
      ], mode: 'execute_plan', currentStep: 1 },
      { reply: 'Tentando novamente', commands: [{ type: 'type', data: { text: 'termo', submit: true } }], plan: [
        { id: '1', description: 'Pesquisar', action: 'type', status: 'pending', successCriteria: 'Resultados' },
        { id: '2', description: 'Continuar', action: 'clickId', status: 'pending', successCriteria: 'Página aberta' },
      ], mode: 'execute_plan', currentStep: 1 },
    ];
    let responseIndex = 0;
    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(responses[Math.min(responseIndex++, responses.length - 1)]) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps, execute } = createDeps();
    deps.navigationTimeoutMs = 1;
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('window.location.href')) return 'https://example.com';
        if (expr.includes('document.readyState')) return 'complete';
        if (expr.includes('nodeCount')) return { nodeCount: 10 };
        return undefined;
      }) as any,
    };
    const result = await runAssistantInteraction({ ollamaClient: mockClient, prompt: 'test', model: 'test', deps });

    expect(execute.mock.calls.length).toBeGreaterThan(1);
    expect(result.execution.length).toBeGreaterThan(1);
    expect(result.success).toBe(false);
  });

  it('captures screenshot and provides images to multimodal model in chat/stream requests', async () => {
    let capturedRequest: any = null;
    const mockClient = {
      chat: vi.fn(async (req: any) => {
        capturedRequest = req;
        return {
          response: JSON.stringify({
            reply: 'Visualmente identificado',
            commands: [{ type: 'click', data: { x: 500, y: 300 } }],
            plan: [{ id: '1', description: 'Clicar', action: 'click', status: 'pending', successCriteria: 'ok' }],
          }),
        };
      }),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps } = createDeps();
    deps.navigationTimeoutMs = 1;
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('document.readyState')) return 'complete';
        if (expr.includes('window.location.href')) return 'https://example.com';
        return undefined;
      }) as any,
      captureScreenshot: vi.fn(async () => 'fake-base64-screenshot-png-data'),
    };

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      allowRemoteScreenshotAnalysis: true,
      prompt: 'clique no botão',
      model: 'gemma4:31b',
      deps,
    });

    expect(deps.browserManager.captureScreenshot).toHaveBeenCalled();
    expect(mockClient.chat).toHaveBeenCalled();
    expect(capturedRequest).toBeDefined();
    expect(capturedRequest.images).toEqual(['fake-base64-screenshot-png-data']);
    expect(result.reply).toBe('Visualmente identificado');
  });

  it('does not capture or send a screenshot to a remote provider without explicit consent', async () => {
    const mockClient = {
      chat: vi.fn(async (request: any) => {
        void request;
        return { response: JSON.stringify({ reply: 'Posso analisar o texto da página.', commands: [] }) };
      }),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps } = createDeps();
    const captureScreenshot = vi.fn(async () => 'private-page-screenshot');
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('document.readyState')) return 'complete';
        if (expr.includes('window.location.href')) return 'https://example.com';
        return undefined;
      }) as any,
      captureScreenshot,
    };

    await runAssistantInteraction({
      ollamaClient: mockClient,
      providerName: 'gemini',
      prompt: 'analise esta screenshot',
      model: 'gemini-test',
      deps,
    });

    expect(captureScreenshot).not.toHaveBeenCalled();
    expect(mockClient.chat).toHaveBeenCalledOnce();
    expect(mockClient.chat.mock.calls[0][0].images).toBeUndefined();
  });

  it('uses rich DOM grounding without invoking ShowUI vision analysis', async () => {
    const mockClient = {
      chat: vi.fn(async (request: any) => {
        void request;
        return { response: JSON.stringify({ reply: 'Encontrei os controles no DOM.', commands: [] }) };
      }),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };
    const { deps } = createDeps();
    const analyzePageContent = vi.fn(async () => ({ description: 'visual scan' }));
    deps.localModels = { analyzePageContent } as any;
    deps.pageUnderstanding = {
      capture: vi.fn(async () => ({ fullText: 'Pesquisa e resultados estruturados presentes na página.' })),
      toContext: vi.fn(() => 'BEGIN_PAGE_UNDERSTANDING\nCONTROLES INTERATIVOS IDENTIFICADOS\nEND_PAGE_UNDERSTANDING'),
    } as any;
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('document.readyState')) return 'complete';
        if (expr.includes('window.location.href')) return 'https://example.com/search';
        return undefined;
      }) as any,
    };

    await runAssistantInteraction({
      ollamaClient: mockClient,
      providerName: 'gemini',
      prompt: 'Pesquise por Oyvyo\nBEGIN_PAGE_UNDERSTANDING\nCONTROLES INTERATIVOS IDENTIFICADOS\nEND_PAGE_UNDERSTANDING',
      model: 'gemini-test',
      deps,
    });

    expect(analyzePageContent).not.toHaveBeenCalled();
    expect(mockClient.chat.mock.calls[0][0].images).toBeUndefined();
  });

  it('rejects text input verification as failed when input field is empty even if text appears in page body', async () => {
    const mockClient = {
      chat: vi.fn(async () => ({
        response: JSON.stringify({
          reply: 'Digitando cidade',
          commands: [{ type: 'replaceText', data: { text: 'Belo Horizonte', x: 417, y: 204 } }],
          plan: [{ id: '1', description: 'Definir origem', action: 'replaceText', status: 'pending', successCriteria: 'Preenchido' }],
        }),
      })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps } = createDeps();
    deps.navigationTimeoutMs = 1;
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('document.readyState')) return 'complete';
        if (expr.includes('window.location.href')) return 'https://example.com';
        // Simular o caso da Decolar: o input focado está vazio (activeValue=''),
        // mas a palavra 'Belo Horizonte' existe no rodapé da página (bodyText)!
        if (expr.includes('nodeCount')) {
          return {
            nodeCount: 100,
            activeTag: 'INPUT',
            activeValue: '', // campo vazio!
            activeText: '',
            editorText: '',
            bodyText: 'Voos baratos saindo de Belo Horizonte para todo o Brasil. Rodapé.',
          };
        }
        return null;
      }) as any,
    };

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'pesquise voo',
      model: 'test-model',
      deps,
    });

    // A verificação DEVE falhar pois o campo de texto está vazio, sem falso positivo
    expect(result.execution[0].verification?.outcome).toBe('failed');
    expect(result.execution[0].verification?.detail).toContain('não foi confirmado no campo de entrada');
    expect(result.success).toBe(false);
  });

  it('captures focus crop (Lupa Visual) on retry when a click command fails verification', async () => {
    const chatRequests: any[] = [];
    const responses = [
      // Tentativa 1: clica fora do alvo
      {
        reply: 'Clicando no calendário',
        commands: [{ type: 'click', data: { x: 688, y: 129 } }],
        plan: [{ id: '1', description: 'Avançar mês', action: 'click', status: 'pending', successCriteria: 'Mês alterado' }],
      },
      // Tentativa 2: recebe a lupa visual e corrige o clique
      {
        reply: 'Corrigindo clique com a lupa visual',
        commands: [{ type: 'clickId', data: { id: 32 } }],
        plan: [{ id: '1', description: 'Avançar mês', action: 'clickId', status: 'pending', successCriteria: 'Mês alterado' }],
      },
    ];
    let respIdx = 0;

    const mockClient = {
      chat: vi.fn(async (req: any) => {
        chatRequests.push(req);
        return {
          response: JSON.stringify(responses[Math.min(respIdx++, responses.length - 1)]),
        };
      }),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps } = createDeps();
    deps.navigationTimeoutMs = 1;
    let evalCount = 0;
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('document.readyState')) return 'complete';
        if (expr.includes('window.location.href')) return 'https://example.com';
        if (expr.includes('nodeCount')) {
          evalCount++;
          // Tentativa 1 não altera nada (inconclusivo/falha), tentativa 2 altera o DOM
          return { nodeCount: evalCount > 2 ? 150 : 100 };
        }
        return null;
      }) as any,
      captureScreenshot: vi.fn(async () => 'full-page-screenshot'),
      captureFocusCrop: vi.fn(async (center: { x: number; y: number }, size?: number) => {
        void size;
        return `cropped-focus-${center.x}-${center.y}`;
      }),
    };

    let visualCheckCount = 0;
    deps.localModels = {
      verifyVisualOutcome: vi.fn(async () => {
        visualCheckCount++;
        // Tentativa 1: Visual Critic constata que o clique falhou
        if (visualCheckCount === 1) {
          return { success: false, observation: 'O calendário permaneceu inalterado' };
        }
        return { success: true, observation: 'Mês alterado com sucesso' };
      }),
    } as any;

    await runAssistantInteraction({
      ollamaClient: mockClient,
      allowRemoteScreenshotAnalysis: true,
      prompt: 'mude o mês',
      model: 'test-model',
      deps,
    });

    // captureFocusCrop deve ter sido acionado após a falha da tentativa 1 nas coordenadas (688, 129)
    expect(deps.browserManager.captureFocusCrop).toHaveBeenCalledWith({ x: 688, y: 129 }, 320);
    // O segundo request ao chat deve conter a imagem de visão geral E a imagem de zoom
    expect(chatRequests.length).toBeGreaterThan(1);
    const secondReq = chatRequests[1];
    expect(secondReq.images).toContain('full-page-screenshot');
    expect(secondReq.images).toContain('cropped-focus-688-129');
    expect(secondReq.messages[0].content).toContain('LUPA VISUAL DE ALTA PRECISÃO');
  });

  it('advances multi-step plan even when model omits mode: execute_plan and plan array in subsequent turns', async () => {
    const responses = [
      // Passo 1: modelo retorna plano inicial com 2 passos
      {
        reply: 'Navegando para a página de busca',
        mode: 'execute_plan',
        currentStep: 1,
        plan: [
          { id: '1', description: 'Navegar para busca', action: 'navigate', status: 'pending', successCriteria: 'Busca aberta' },
          { id: '2', description: 'Clicar no botão pesquisar', action: 'click', status: 'pending', successCriteria: 'Resultados exibidos' },
        ],
        commands: [{ type: 'navigate', data: { url: 'https://example.com/search' } }],
      },
      // Passo 2: modelo OMITIU mode e OMITIU plan (comportamento típico de LLMs)
      {
        reply: 'Clicando no botão pesquisar',
        commands: [{ type: 'click', data: { x: 300, y: 150 } }],
      },
    ];

    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(responses.shift()) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps, execute } = createDeps();
    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'pesquise algo',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(true);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0][0].type).toBe('navigate');
    expect(execute.mock.calls[1][0].type).toBe('click');
    expect(result.parsed?.plan).toHaveLength(2);
    expect(result.parsed?.currentStep).toBe(2);
  });

  it('does not revert completedSteps on inconclusive click verification and advances to next step', async () => {
    const responses = [
      // Passo 1: clique que terá verificação inconclusiva (sem mutação no DOM)
      {
        reply: 'Abrindo menu',
        mode: 'execute_plan',
        currentStep: 1,
        plan: [
          { id: '1', description: 'Abrir menu', action: 'click', status: 'pending', successCriteria: 'Menu aberto' },
          { id: '2', description: 'Clicar na opção perfil', action: 'click', status: 'pending', successCriteria: 'Perfil aberto' },
        ],
        commands: [{ type: 'click', data: { x: 100, y: 50 } }],
      },
      // Passo 2
      {
        reply: 'Clicando no perfil',
        mode: 'execute_plan',
        currentStep: 2,
        commands: [{ type: 'click', data: { x: 100, y: 120 } }],
      },
    ];

    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(responses.shift()) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps, execute } = createDeps();
    // Simular browserManager onde nodeCount não muda (mutação = 0 -> resultado inconclusivo)
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('document.readyState')) return 'complete';
        if (expr.includes('window.location.href')) return 'https://example.com';
        if (expr.includes('nodeCount')) {
          return {
            nodeCount: 50,
            activeTag: 'BODY',
            bodyTextLength: 100,
          };
        }
        return undefined;
      }) as any,
    };

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'abra o perfil',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(true);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(result.parsed?.currentStep).toBe(2);
  });

  it('completes a 4-step workflow through the SDD harness', async () => {
    const responses = [
      {
        reply: 'Iniciando: Passo 1',
        mode: 'execute_plan',
        plan: [
          { id: '1', description: 'Navegar', action: 'navigate', status: 'pending', successCriteria: 'página carregada' },
          { id: '2', description: 'Digitar busca', action: 'type', status: 'pending', successCriteria: 'texto inserido' },
          { id: '3', description: 'Clicar buscar', action: 'click', status: 'pending', successCriteria: 'busca enviada' },
          { id: '4', description: 'Resumo final', action: 'summarize', status: 'pending', successCriteria: 'resumo pronto' },
        ],
        commands: [{ type: 'navigate', data: { url: 'https://site.com' } }],
      },
      {
        reply: 'Passo 2: digitando',
        commands: [{ type: 'type', data: { text: 'oyvyo' } }],
      },
      {
        reply: 'Passo 3: clicando',
        commands: [{ type: 'click', data: { x: 250, y: 100 } }],
      },
      {
        reply: 'Passo 4: Resumo dos resultados obtidos com sucesso.',
        commands: [],
      },
    ];

    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(responses.shift()) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps, execute } = createDeps();
    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'fluxo completo de busca e resumo',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(true);
    expect(execute).toHaveBeenCalledTimes(3);
    expect(result.reply).toContain('Resumo dos resultados');
    expect(result.parsed?.plan).toHaveLength(4);
    expect(result.parsed?.currentStep).toBe(4);
  });

  it('handles atomic plan with intermediate verify/observe steps without commands', async () => {
    const responses = [
      {
        reply: 'Iniciando: posicionando cursor no campo de busca',
        mode: 'execute_plan',
        plan: [
          { id: '1', description: 'Mover cursor até o campo de busca', action: 'move', type: 'action', status: 'pending', successCriteria: 'cursor posicionado' },
          { id: '2', description: 'Digitar termo no campo', action: 'type', type: 'action', status: 'pending', successCriteria: 'termo digitado' },
          { id: '3', description: 'Pressionar Enter', action: 'keyPress', type: 'action', status: 'pending', successCriteria: 'enter pressionado' },
          { id: '4', description: 'Avaliar resultados e localizar projeto hermes', action: 'verify', type: 'verify', status: 'pending', successCriteria: 'projeto hermes localizado' },
          { id: '5', description: 'Clicar no link do projeto hermes', action: 'click', type: 'action', status: 'pending', successCriteria: 'página do projeto aberta' },
          { id: '6', description: 'Avaliar tela e localizar aba variáveis', action: 'verify', type: 'verify', status: 'pending', successCriteria: 'aba variáveis visível' },
          { id: '7', description: 'Clicar na aba variáveis', action: 'click', type: 'action', status: 'pending', successCriteria: 'aba variáveis aberta' },
        ],
        commands: [{ type: 'move', data: { x: 600, y: 400 } }],
      },
      {
        reply: 'Passo 2: digitando hermes',
        commands: [{ type: 'type', data: { text: 'hermes' } }],
      },
      {
        reply: 'Passo 3: pressionando enter',
        commands: [{ type: 'keyPress', data: { key: 'Enter' } }],
      },
      {
        reply: 'Passo 4: Avaliei os resultados na tela. O projeto Hermes está visível na tabela em (x: 500, y: 300).',
        sceneDescription: 'Resultados carregados com projeto Hermes em destaque',
        commands: [],
      },
      {
        reply: 'Passo 5: clicando no projeto hermes',
        commands: [{ type: 'click', data: { x: 500, y: 300 } }],
      },
      {
        reply: 'Passo 6: Avaliei a tela interna do projeto. A aba Variáveis está visível no menu secundário em (x: 300, y: 150).',
        sceneDescription: 'Página do projeto Hermes carregada com menu de abas',
        commands: [],
      },
      {
        reply: 'Passo 7: clicando na aba variáveis',
        commands: [{ type: 'click', data: { x: 300, y: 150 } }],
      },
    ];

    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(responses.shift()) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps, execute } = createDeps();
    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'busque por hermes, avalie resultados, acesse o projeto e abra a aba de variáveis',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(true);
    expect(execute).toHaveBeenCalledTimes(5); // 5 comandos físicos (move, type, keyPress, click, click)
    expect(result.parsed?.plan).toHaveLength(7);
    expect(result.parsed?.currentStep).toBe(7);
  });

  it('dynamically replans remaining steps when model detects a new interface state', async () => {
    const responses = [
      {
        reply: 'Iniciando passo 1: digitação',
        mode: 'execute_plan',
        plan: [
          { id: '1', description: 'Digitar busca', action: 'type', status: 'pending', successCriteria: 'texto digitado' },
          { id: '2', description: 'Avaliar resultados', action: 'verify', status: 'pending', successCriteria: 'resultado visível' },
          { id: '3', description: 'Clicar no item', action: 'click', status: 'pending', successCriteria: 'item aberto' },
        ],
        commands: [{ type: 'type', data: { text: 'hermes' } }],
      },
      {
        reply: 'Passo 2: avaliando resultados. O item está abaixo da dobra, preciso rolar a tela antes de clicar.',
        replan: true,
        plan: [
          { id: '1', description: 'Rolar página para encontrar item', action: 'scroll', status: 'pending', successCriteria: 'página rolada' },
          { id: '2', description: 'Clicar no item hermes', action: 'click', status: 'pending', successCriteria: 'item aberto' },
        ],
        commands: [{ type: 'scroll', data: { amount: 300 } }],
      },
      {
        reply: 'Passo 3 (replanejado): clicando no item hermes visível agora',
        commands: [{ type: 'click', data: { x: 500, y: 400 } }],
      },
    ];

    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(responses.shift()) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps, execute } = createDeps();
    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'buscar e abrir item',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(true);
    expect(execute).toHaveBeenCalledTimes(3); // type, scroll, click
    expect(result.parsed?.plan).toHaveLength(3); // 1 concluído + 2 novos replanejados
    expect(result.parsed?.currentStep).toBe(3);
  });

  it('correctly calculates and formats scroll metrics', async () => {
    const mockBrowserManager = {
      evaluate: vi.fn(async () => ({
        scrollTop: 200,
        scrollHeight: 2000,
        viewportHeight: 600,
        canScrollDown: true,
        canScrollUp: true,
        remainingBelowPx: 1200,
        percentScrolled: 40,
      })),
    };

    const metrics = await fetchScrollMetrics(mockBrowserManager as any);
    expect(metrics).not.toBeNull();
    expect(metrics?.canScrollDown).toBe(true);
    expect(metrics?.remainingBelowPx).toBe(1200);

    const block = formatScrollStateBlock(metrics);
    expect(block).toContain('[ESTADO DE NAVEGAÇÃO E ROLAGEM DA PÁGINA]');
    expect(block).toContain('Mais conteúdo disponível abaixo da dobra: SIM');
    expect(block).toContain('REGRA DE EXPLORAÇÃO ESPACIAL');
  });

  it('includes spatial scroll hint in prompt when model cannot find element and canScrollDown is true', async () => {
    const responses = [
      {
        reply: 'Passo 1: não encontrei o botão de configurações no topo da tela',
        mode: 'execute_plan',
        plan: [
          { id: '1', description: 'Encontrar o botão configurações', action: 'scroll', status: 'pending', successCriteria: 'botão encontrado' },
          { id: '2', description: 'Confirmar configurações visíveis', action: 'verify', type: 'verify', status: 'pending', successCriteria: 'configurações visíveis' },
        ],
        commands: [], // modelo não achou o elemento no topo e mandou vazio
      },
      {
        reply: 'Rolar página para baixo para localizar o botão',
        currentStep: 1,
        commands: [{ type: 'scroll', data: { amount: 500, direction: 'down' } }],
      },
      {
        reply: 'Botão configurações visível após rolagem',
        commands: [],
      },
    ];

    let capturedPromptOnSecondCall = '';
    const mockClient = {
      chat: vi.fn(async (args: any) => {
        if (mockClient.chat.mock.calls.length === 2) {
          capturedPromptOnSecondCall = args.messages[0].content;
        }
        return { response: JSON.stringify(responses.shift()) };
      }),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps, execute } = createDeps();
    deps.browserManager = {
      evaluate: vi.fn(async (expr: string): Promise<any> => {
        if (expr.includes('readyState')) return 'complete';
        if (expr.includes('scrollTop') || expr.includes('scrollHeight')) {
          return {
            scrollTop: 0,
            scrollHeight: 2400,
            viewportHeight: 700,
            canScrollDown: true,
            canScrollUp: false,
            remainingBelowPx: 1700,
            percentScrolled: 29,
          };
        }
        if (expr.includes('location.href')) return 'https://example.com';
        return undefined;
      }),
    };

    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'clique em configurações no rodapé',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(true);
    expect(capturedPromptOnSecondCall).toContain('[ORIENTAÇÃO DE EXPLORAÇÃO ESPACIAL / ROLAGEM]');
    expect(capturedPromptOnSecondCall).toContain('1700px');
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ type: 'scroll' }));
  }, 10_000);

  it('emits atomic replaceText for combobox fields and datepicker interactions', async () => {
    const responses = [
      {
        reply: 'Preenchendo o campo de origem com Rio de Janeiro',
        mode: 'execute_plan',
        currentStep: 1,
        plan: [
          { id: '1', description: 'Preencher origem com Rio de Janeiro', action: 'replaceText', status: 'pending', successCriteria: 'texto digitado' },
          { id: '2', description: 'Selecionar opção no autocomplete', action: 'click', status: 'pending', successCriteria: 'origem selecionada' },
        ],
        commands: [{ type: 'replaceText', data: { text: 'Rio de Janeiro', id: 30 } }],
      },
      {
        reply: 'Selecionando opção Rio de Janeiro no autocomplete',
        commands: [{ type: 'clickId', data: { id: 31 } }],
      },
    ];

    const mockClient = {
      chat: vi.fn(async () => ({ response: JSON.stringify(responses.shift()) })),
      generate: vi.fn(async () => ({ response: '' })),
      listModels: vi.fn(async () => []),
    };

    const { deps, execute } = createDeps();
    const result = await runAssistantInteraction({
      ollamaClient: mockClient,
      prompt: 'buscar voos de Rio de Janeiro',
      model: 'test-model',
      deps,
    });

    expect(result.success).toBe(true);
    expect(execute).toHaveBeenNthCalledWith(1, expect.objectContaining({
      type: 'replaceText',
      data: expect.objectContaining({ text: 'Rio de Janeiro', id: 30 }),
    }));
    expect(execute).toHaveBeenNthCalledWith(2, expect.objectContaining({
      type: 'clickId',
      data: expect.objectContaining({ id: 31 }),
    }));
  });
});

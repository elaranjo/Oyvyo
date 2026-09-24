import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LlmGateway } from '../ai/llm_gateway';
import type { ModelClient, ModelResult } from '../ai/model_client';

describe('LlmGateway', () => {
  let gateway: LlmGateway;
  let mockEmbeddedClient: ModelClient;
  let mockCloudClient: ModelClient;

  beforeEach(() => {
    mockEmbeddedClient = {
      chat: vi.fn().mockResolvedValue({ response: 'Resposta local do Qwen' }),
      generate: vi.fn().mockResolvedValue({ response: 'Texto gerado local' }),
      listModels: vi.fn().mockResolvedValue(['qwen3-vl-2b']),
    };

    mockCloudClient = {
      chat: vi.fn().mockResolvedValue({ response: 'Resposta da nuvem' }),
      generate: vi.fn().mockResolvedValue({ response: 'Texto gerado na nuvem' }),
      listModels: vi.fn().mockResolvedValue(['gpt-4o-mini']),
    };

    gateway = new LlmGateway();
    gateway.registerProvider('embedded', mockEmbeddedClient);
    gateway.registerProvider('openai', mockCloudClient);
  });

  it('routes to active provider by default and measures latency/tokens', async () => {
    gateway.setActiveProvider('embedded');
    const result = await gateway.chat({
      messages: [{ role: 'user', content: 'Olá modelo' }],
    });

    expect(result.provider).toBe('embedded');
    expect(result.response).toBe('Resposta local do Qwen');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.tokensUsed).toBeGreaterThan(0);
    expect(mockEmbeddedClient.chat).toHaveBeenCalled();
  });

  it('allows overriding provider for specific requests', async () => {
    gateway.setActiveProvider('embedded');
    const result = await gateway.chat(
      {
        messages: [{ role: 'user', content: 'Pergunta complexa' }],
      },
      'openai',
    );

    expect(result.provider).toBe('openai');
    expect(result.response).toBe('Resposta da nuvem');
    expect(mockCloudClient.chat).toHaveBeenCalled();
    expect(mockEmbeddedClient.chat).not.toHaveBeenCalled();
  });

  it('routes user message through System-1 DecisionGate (Laya)', async () => {
    const mockDecisionGate = {
      routeIntent: vi.fn().mockResolvedValue({
        route: 'chat',
        confidence: 0.96,
        applied: true,
      }),
    };

    gateway.setDecisionGate(mockDecisionGate as any);
    const triage = await gateway.routeUserMessage('Qual é a capital da França?', {
      executeDirectChatIfChat: true,
    });

    expect(triage.route).toBe('chat');
    expect(triage.confidence).toBe(0.96);
    expect(triage.system1Applied).toBe(true);
    expect(triage.directResponse).toBe('Resposta local do Qwen');
  });

  it('routes automation commands without calling direct chat', async () => {
    const mockDecisionGate = {
      routeIntent: vi.fn().mockResolvedValue({
        route: 'automation',
        confidence: 0.92,
        applied: true,
      }),
    };

    gateway.setDecisionGate(mockDecisionGate as any);
    const triage = await gateway.routeUserMessage('Acesse o site do github e faça login', {
      executeDirectChatIfChat: true,
    });

    expect(triage.route).toBe('automation');
    expect(triage.directResponse).toBeUndefined();
  });

  it('streams responses chunk by chunk or falls back to single complete event', async () => {
    const events: string[] = [];
    for await (const event of gateway.stream({ prompt: 'Gerar resumo' })) {
      events.push(event.text);
    }

    expect(events).toContain('Texto gerado local');
  });
});

import { describe, it, expect, vi } from 'vitest';
import { LlmGateway } from '../ai/llm_gateway';
import type { ModelClient } from '../ai/model_client';

describe('LlmGateway Cloud Escalation & Fallback', () => {
  it('should decompose goal using cloud provider when available', async () => {
    const gateway = new LlmGateway();
    const mockCloudClient: ModelClient = {
      chat: vi.fn().mockResolvedValue({
        response: JSON.stringify(['Filter flights under 200', 'Select cheapest option']),
      }),
      generate: vi.fn(),
      listModels: vi.fn(),
    };

    gateway.registerProvider('gemini', mockCloudClient);
    gateway.setActiveProvider('gemini');

    const res = await gateway.decomposeComplexGoal('Find cheapest flight');
    expect(res.fallbackApplied).toBe(false);
    expect(res.subgoals).toEqual(['Filter flights under 200', 'Select cheapest option']);
    expect(res.providerUsed).toBe('gemini');
  });

  it('should degrade graciouly to local heuristics when cloud provider fails', async () => {
    const gateway = new LlmGateway();
    const failingCloudClient: ModelClient = {
      chat: vi.fn().mockRejectedValue(new Error('Network error or API key missing')),
      generate: vi.fn(),
      listModels: vi.fn(),
    };

    gateway.registerProvider('cloud-fail', failingCloudClient);
    gateway.setActiveProvider('cloud-fail');

    const res = await gateway.decomposeComplexGoal('Find best flight deal');
    expect(res.fallbackApplied).toBe(true);
    expect(res.providerUsed).toBe('local-heuristics-rust');
    expect(res.subgoals).toEqual(['Find best flight deal']);
  });
});

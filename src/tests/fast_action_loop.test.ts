import { describe, it, expect, vi } from 'vitest';
import { FastActionLoop } from '../ai/fast_action_loop';
import type { ModelClient } from '../ai/model_client';

describe('FastActionLoop', () => {
  it('should parse valid JSON action with thought and target_id', async () => {
    const loop = new FastActionLoop();
    const mockClient: ModelClient = {
      chat: vi.fn().mockResolvedValue({
        response: JSON.stringify({
          thought: 'Clicking submit button to proceed',
          action: 'click',
          target_id: 3,
        }),
      }),
      generate: vi.fn(),
      listModels: vi.fn(),
    };

    const res = await loop.executeStep(
      mockClient,
      'qwen2.5-coder:1.5b',
      'Click Submit',
      '[3] Button "Submit"'
    );

    expect(res.validationSuccess).toBe(true);
    expect(res.command.action).toBe('click');
    expect(res.command.target_id).toBe(3);
    expect(res.command.thought).toBe('Clicking submit button to proceed');
    expect(res.retries).toBe(0);
  });

  it('should retry automatically when model returns invalid JSON on first attempt', async () => {
    const loop = new FastActionLoop();
    const mockClient: ModelClient = {
      chat: vi
        .fn()
        .mockResolvedValueOnce({ response: 'Invalid output string without JSON' })
        .mockResolvedValueOnce({
          response: JSON.stringify({
            thought: 'Typing email address',
            action: 'type',
            target_id: 1,
            value: 'user@example.com',
          }),
        }),
      generate: vi.fn(),
      listModels: vi.fn(),
    };

    const res = await loop.executeStep(
      mockClient,
      'qwen2.5-coder:1.5b',
      'Type email',
      '[1] Input "Email"'
    );

    expect(res.validationSuccess).toBe(true);
    expect(res.command.action).toBe('type');
    expect(res.command.value).toBe('user@example.com');
    expect(res.retries).toBe(1);
  });
});

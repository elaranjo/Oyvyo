import { describe, expect, it, vi } from 'vitest';
import { loadEmbeddedModelStatus } from '../ui/embedded_model_status';

describe('embedded model status loading', () => {
  it('waits for the Rust sidecar before checking installed files', async () => {
    const api = {
      getRustSidecarStatus: vi.fn()
        .mockResolvedValueOnce({ state: 'starting' })
        .mockResolvedValueOnce({ state: 'ready' }),
      getEmbeddedModelStatus: vi.fn().mockResolvedValue({ status: 'installed' }),
    };

    await expect(loadEmbeddedModelStatus(api, 'qwen2.5-0.5b', {
      pause: async () => undefined,
    })).resolves.toMatchObject({ status: 'installed' });
    expect(api.getEmbeddedModelStatus).toHaveBeenCalledTimes(1);
  });

  it('keeps checking integrity until a downloaded model is reported installed', async () => {
    const api = {
      getRustSidecarStatus: vi.fn().mockResolvedValue({ state: 'ready' }),
      getEmbeddedModelStatus: vi.fn()
        .mockResolvedValueOnce({ status: 'verifying' })
        .mockResolvedValueOnce({ status: 'verifying' })
        .mockResolvedValueOnce({ status: 'installed' }),
    };

    await expect(loadEmbeddedModelStatus(api, 'showui-2b', {
      pause: async () => undefined,
    })).resolves.toMatchObject({ status: 'installed' });
    expect(api.getEmbeddedModelStatus).toHaveBeenCalledTimes(3);
  });

  it('stops polling when the settings panel is unmounted', async () => {
    let active = true;
    const api = {
      getRustSidecarStatus: vi.fn().mockResolvedValue({ state: 'ready' }),
      getEmbeddedModelStatus: vi.fn().mockResolvedValue({ status: 'verifying' }),
    };

    const result = await loadEmbeddedModelStatus(api, 'showui-2b', {
      shouldContinue: () => active,
      pause: async () => { active = false; },
      maxVerificationChecks: 5,
    });

    expect(result.status).toBe('loading');
    expect(api.getEmbeddedModelStatus).toHaveBeenCalledTimes(1);
  });
});

import { describe, it, expect, vi } from 'vitest';
import { VisualGroundingTool } from '../ai/visual_grounding_tool';
import type { ModelClient } from '../ai/model_client';

describe('VisualGroundingTool', () => {
  it('should remain unloaded until agent panel is explicitly opened', () => {
    const tool = new VisualGroundingTool();
    expect(tool.isLoaded).toBe(false);

    tool.setAgentPanelState(true);
    expect(tool.isLoaded).toBe(false);

    tool.setAgentPanelState(false);
    expect(tool.isLoaded).toBe(false);
  });

  it('should throw error if groundElement is called with agent panel closed', async () => {
    const tool = new VisualGroundingTool();
    await expect(tool.groundElement(null as any, 'canvas play button')).rejects.toThrow(
      'Visual model is not loaded'
    );
  });

  it('should capture single CDP screenshot and return [x, y] coordinates when panel is open', async () => {
    const tool = new VisualGroundingTool();
    const mockModelClient: ModelClient = {
      chat: vi.fn().mockResolvedValue({
        response: JSON.stringify([0.25, 0.3]),
      }),
      generate: vi.fn(),
      listModels: vi.fn(),
    };

    tool.setAgentPanelState(true, mockModelClient, 'showui-2b');

    const mockCdpClient = {
      Runtime: { evaluate: vi.fn().mockResolvedValue({ result: { value: { width: 1000, height: 600 } } }) },
      Page: {
        captureScreenshot: vi.fn().mockResolvedValue({ data: 'fake_base64_image_data' }),
      },
    };

    const res = await tool.groundElement(mockCdpClient, 'red canvas button');
    expect(mockCdpClient.Page.captureScreenshot).toHaveBeenCalled();
    expect(res.x).toBe(250);
    expect(res.y).toBe(180);
    expect(res.confidence).toBe(0);
  });
});

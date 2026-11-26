import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmbeddedModels } from '../ai/embedded_models';
import { VisualGroundingTool } from '../ai/visual_grounding_tool';
import { capturePngFixture } from './fixtures/capture_png_fixture';

afterEach(() => { vi.restoreAllMocks(); });
describe('real image transport contract', () => {
  it('sends complete image bytes to the Rust-owned visual worker', async () => {
    const analyzeWithVision = vi.fn().mockResolvedValue('[0.25,0.5]');
    const loadModel = vi.fn().mockResolvedValue(undefined);
    const sidecar = {
      status: { state: 'ready', capabilities: ['models.showui-vision', 'models.request-cancellation.v1'] },
      getModelDownloadStatus: vi.fn().mockResolvedValue({ model_id: 'showui-2b', status: 'installed', received: 0, total: 0 }),
      loadModel,
      analyzeWithVision,
    };
    const embedded = new EmbeddedModels({ modelsDir: '/missing', getSidecar: () => sidecar as any });
    embedded.pinActiveTask();
    const pixels = 'iVBORw0KGgo_COMPLETE_IMAGE_SENTINEL';
    await expect(embedded.analyzeImage(pixels, 'Find the blue button')).resolves.toEqual({ response: '[0.25,0.5]' });
    expect(loadModel).toHaveBeenCalledWith('showui-2b', { signal: expect.any(AbortSignal) });
    expect(analyzeWithVision).toHaveBeenCalledWith(pixels, 'Find the blue button', 'answer', { signal: expect.any(AbortSignal) });
  });
  it('does not run text generation as a substitute for vision', async () => {
    const analyzeWithVision = vi.fn().mockResolvedValue('observed');
    const sidecar = {
        status: { state: 'ready', capabilities: ['models.showui-vision', 'models.request-cancellation.v1'] },
        getModelDownloadStatus: vi.fn().mockResolvedValue({ model_id: 'showui-2b', status: 'installed', received: 0, total: 0 }),
        loadModel: vi.fn().mockResolvedValue(undefined),
        analyzeWithVision,
    };
    const embedded = new EmbeddedModels({ modelsDir: '/missing', getSidecar: () => sidecar as any });
    embedded.pinActiveTask();
    const generate = vi.spyOn(embedded, 'generate');
    await embedded.analyzeImage('actual-image-bytes', 'read screen');
    expect(analyzeWithVision).toHaveBeenCalledWith('actual-image-bytes', 'read screen', 'answer', { signal: expect.any(AbortSignal) });
    expect(generate).not.toHaveBeenCalled();
  });
  it('marks coordinate localization as grounding while keeping screenshot review in answer mode', async () => {
    const analyzeWithVision = vi.fn().mockResolvedValue('[0.5,0.5]');
    const sidecar = {
        status: { state: 'ready', capabilities: ['models.showui-vision', 'models.request-cancellation.v1'] },
        getModelDownloadStatus: vi.fn().mockResolvedValue({ model_id: 'showui-2b', status: 'installed', received: 0, total: 0 }),
        loadModel: vi.fn().mockResolvedValue(undefined),
        analyzeWithVision,
    };
    const embedded = new EmbeddedModels({ getSidecar: () => sidecar as any });
    embedded.pinActiveTask();

    await embedded.analyzeImage('screenshot', 'Is the modal visible?');
    await embedded.analyzeImage('screenshot', 'Find the Continue button.', 'showui-2b:grounding');

    expect(analyzeWithVision).toHaveBeenNthCalledWith(1, 'screenshot', 'Is the modal visible?', 'answer', { signal: expect.any(AbortSignal) });
    expect(analyzeWithVision).toHaveBeenNthCalledWith(2, 'screenshot', 'Find the Continue button.', 'grounding', { signal: expect.any(AbortSignal) });
  });
  it('rejects unavailable vision instead of claiming successful verification', async () => {
    const embedded = new EmbeddedModels({ modelsDir: '/missing' });
    await expect(embedded.inspectActionOutcome({ screenshotBase64: 'image', expectedOutcome: 'effect evidence' })).rejects.toThrow('painel');
  });
  it('does not return a fabricated default click when grounding fails', async () => {
    const tool = new VisualGroundingTool();
    tool.setAgentPanelState(true, { chat: vi.fn().mockResolvedValue({ response: 'not found' }), generate: vi.fn(), listModels: vi.fn() });
    await expect(tool.groundElement({
      Page: { captureScreenshot: async () => ({ data: capturePngFixture('missing-button') }) },
      Runtime: { evaluate: async () => ({ result: { value: { width: 1000, height: 800 } } }) },
    }, 'missing button')).rejects.toThrow('Nenhum clique');
  });
});

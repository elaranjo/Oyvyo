import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmbeddedModels } from '../ai/embedded_models';
import { LocalVisionServer } from '../ai/local_vision_server';
import { VisualGroundingTool } from '../ai/visual_grounding_tool';

afterEach(() => { vi.restoreAllMocks(); });
describe('real image transport contract', () => {
  it('sends complete image_url bytes to the private local multimodal worker', async () => {
    const server = new LocalVisionServer({ modelPath: '/model.gguf', projectorPath: '/mmproj.gguf' });
    (server as any).child = {}; (server as any).endpoint = 'http://127.0.0.1:54321';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: '[0.25,0.5]' } }] })));
    const pixels = 'iVBORw0KGgo_COMPLETE_IMAGE_SENTINEL';
    await expect(server.analyze(pixels, 'Find the blue button')).resolves.toBe('[0.25,0.5]');
    const body = JSON.parse(fetchMock.mock.calls[0][1]!.body as string);
    expect(body.messages[0].content[0]).toEqual({ type: 'image_url', image_url: { url: `data:image/png;base64,${pixels}` } });
    expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:54321/v1/chat/completions');
    expect(body.messages).toHaveLength(1);
  });
  it('does not run text generation as a substitute for vision', async () => {
    const embedded = new EmbeddedModels({ modelsDir: '/missing' });
    embedded.pinActiveTask();
    const analyze = vi.fn().mockResolvedValue('observed');
    (embedded as any).vision = { analyze };
    const generate = vi.spyOn(embedded, 'generate');
    await embedded.analyzeImage('actual-image-bytes', 'read screen');
    expect(analyze).toHaveBeenCalledWith('actual-image-bytes', 'read screen');
    expect(generate).not.toHaveBeenCalled();
  });
  it('rejects unavailable vision instead of claiming successful verification', async () => {
    const embedded = new EmbeddedModels({ modelsDir: '/missing' });
    await expect(embedded.verifyActionOutcome({ screenshotBase64: 'image', expectedOutcome: 'success' })).rejects.toThrow('painel');
  });
  it('does not return a fabricated default click when grounding fails', async () => {
    const tool = new VisualGroundingTool();
    tool.setAgentPanelState(true, { chat: vi.fn().mockResolvedValue({ response: 'not found' }), generate: vi.fn(), listModels: vi.fn() });
    await expect(tool.groundElement({
      Page: { captureScreenshot: async () => ({ data: 'image' }) },
      Runtime: { evaluate: async () => ({ result: { value: { width: 1000, height: 800 } } }) },
    }, 'missing button')).rejects.toThrow('Nenhum clique');
  });
});

import { describe, expect, it, vi } from 'vitest';
import os from 'os';
import {
  EmbeddedModels,
  type EmbeddedModelOptions,
  DEFAULT_EMBEDDED_MODELS,
  parseQwenBoundingBoxes,
} from '../ai/embedded_models';
import type { ModelClient, ModelGenerateRequest } from '../ai/model_client';

function makeInstance(modelsDir: string): EmbeddedModels {
  const options: EmbeddedModelOptions = { modelsDir };
  return new EmbeddedModels(options);
}

describe('EmbeddedModels', () => {
  it('is assignable to the ModelClient contract', () => {
    const instance = new EmbeddedModels({ modelsDir: os.tmpdir() });
    const client: ModelClient = instance;
    expect(typeof client.generate).toBe('function');
    expect(typeof client.chat).toBe('function');
    expect(typeof client.listModels).toBe('function');
    expect(typeof client.analyzeImage).toBe('function');
  });

  it('contains showui-2b in DEFAULT_EMBEDDED_MODELS catalog with multimodal config', () => {
    const showui = DEFAULT_EMBEDDED_MODELS['showui-2b'];
    expect(showui).toBeDefined();
    expect(showui.isMultimodal).toBe(true);
    expect(showui.modelFilename).toBe('showui-2b-q4_k_m.gguf');
    expect(showui.mmprojFilename).toBe('mmproj-Qwen2-VL-2B-Instruct-f16.gguf');
    expect(showui.modelRevision).toBe('cfd699cde040d7957268808340f60fbf46764085');
    expect(showui.modelSha256).toBe('b0b54bed46b8ff5aa242d5006fd38aec06adf262ac762f51f067e5526096e34c');
    expect(showui.modelSizeApproxBytes).toBe(1_117_319_680);
    expect(showui.mmprojRevision).toBe('bb307c036e8a1ed7b663bbd0c35b41c4c9294cfd');
    expect(showui.mmprojSha256).toBe('ecb20cabcdd8dbc277de06bd6eb980aeb2adfaaba9f199a434e328d205675d03');
    expect(showui.mmprojSizeApproxBytes).toBe(1_331_656_160);
    expect(DEFAULT_EMBEDDED_MODELS['qwen2.5-0.5b'].modelSizeApproxBytes).toBe(491_400_032);
  });

  it('supports unload() cleanly and resets lifecycle state', async () => {
    const instance = makeInstance(os.tmpdir());
    expect(instance.isReady).toBe(false);
    await expect(instance.unload()).resolves.toBeUndefined();
    expect(instance.isReady).toBe(false);
  });

  it('gets installation status from Rust instead of reading model files in Node', async () => {
    const getModelDownloadStatus = vi.fn(async (modelId: string) => ({
      model_id: modelId,
      status: modelId === 'showui-2b' ? 'partial' : 'installed',
      received: 0,
      total: 0,
    }));
    const instance = new EmbeddedModels({
      getSidecar: () => ({ status: { state: 'ready' }, getModelDownloadStatus } as any),
    });
    await expect(instance.getVerifiedModelStatus('showui-2b')).resolves.toBe('partial');
    await expect(instance.getVerifiedModelStatus('qwen2.5-0.5b')).resolves.toBe('installed');
    expect(getModelDownloadStatus).toHaveBeenCalledWith('showui-2b');
    expect(getModelDownloadStatus).toHaveBeenCalledWith('qwen2.5-0.5b');
  });

  it('starts downloads in Rust and relays verified completion progress', async () => {
    const startModelDownload = vi.fn(async () => ({ model_id: 'qwen2.5-0.5b', status: 'downloading', received: 0, total: 491_400_032 }));
    const getModelDownloadStatus = vi.fn()
      .mockResolvedValueOnce({ model_id: 'qwen2.5-0.5b', status: 'downloading', file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf', received: 240_000_000, total: 491_400_032 })
      .mockResolvedValueOnce({ model_id: 'qwen2.5-0.5b', status: 'installed', received: 491_400_032, total: 491_400_032 });
    const onDownloadProgress = vi.fn();
    const instance = new EmbeddedModels({
      getSidecar: () => ({ status: { state: 'ready' }, startModelDownload, getModelDownloadStatus } as any),
      onDownloadProgress,
    });
    await expect(instance.downloadModel(DEFAULT_EMBEDDED_MODELS['qwen2.5-0.5b'])).resolves.toBe(true);
    expect(startModelDownload).toHaveBeenCalledWith('qwen2.5-0.5b');
    expect(onDownloadProgress).toHaveBeenLastCalledWith(expect.objectContaining({
      modelId: 'qwen2.5-0.5b', percentage: 100, status: 'completed',
    }));
    expect(instance.getModelStatus('qwen2.5-0.5b')).toBe('installed');
  });

  it('does not start a model download if the Rust sidecar is not ready', async () => {
    const instance = new EmbeddedModels({ getSidecar: () => ({ status: { state: 'starting' } } as any) });
    await expect(instance.downloadModel(DEFAULT_EMBEDDED_MODELS['showui-2b'])).resolves.toBe(false);
  });

  it('throws a clear error from generate() when models are not initialized', async () => {
    const instance = makeInstance(os.tmpdir());
    const request: ModelGenerateRequest = { prompt: 'hello' };
    await expect(instance.generate(request)).rejects.toThrow(
      '[EmbeddedModels] Models not initialized',
    );
  });

  it('parses JSON format Qwen2-VL bounding boxes into real pixel coordinates', () => {
    const sampleOutput = `Here are the interactive elements:
{"label": "Submit button", "box_2d": [100, 200, 150, 400]}
{"label": "Search input", "box_2d": [50, 100, 80, 500]}`;

    const viewport = { width: 1000, height: 800 };
    const elements = parseQwenBoundingBoxes(sampleOutput, viewport);

    expect(elements).toHaveLength(2);
    expect(elements[0].label).toBe('Submit button');
    // ymin=100 (10% of 800) = 80px, xmin=200 (20% of 1000) = 200px
    expect(elements[0].pixelRect.y).toBe(80);
    expect(elements[0].pixelRect.x).toBe(200);
    expect(elements[0].center.x).toBe(300);
    expect(elements[0].center.y).toBe(100);
  });

  it('parses token format <|box_start|>(ymin,xmin,ymax,xmax)<|box_end|> bounding boxes as fallback', () => {
    const sampleOutput = `Target at <|box_start|>(500, 250, 600, 750)<|box_end|>`;
    const viewport = { width: 1920, height: 1080 };
    const elements = parseQwenBoundingBoxes(sampleOutput, viewport);

    expect(elements).toHaveLength(1);
    expect(elements[0].pixelRect.y).toBe(Math.round((500 / 1000) * 1080));
    expect(elements[0].pixelRect.x).toBe(Math.round((250 / 1000) * 1920));
  });

  it('supports ensureReady() idempotently and respects task pinning', async () => {
    const instance = makeInstance(os.tmpdir());
    await expect(instance.ensureReady()).resolves.toBe(false);

    instance.pinActiveTask();
    instance.touchActivity();
    instance.unpinActiveTask();
    expect(instance.isReady).toBe(false);
  });

  it('uses the Rust sidecar for reasoning load and structured chat inference', async () => {
    const loadModel = vi.fn(async () => undefined);
    const chatWithModel = vi.fn(async () => '{"reply":"ok"}');
    const sidecar = {
      status: { state: 'ready', capabilities: ['models.qwen-chat'] },
      getModelDownloadStatus: vi.fn(async () => ({ model_id: 'qwen2.5-0.5b', status: 'installed', received: 0, total: 0 })),
      loadModel,
      chatWithModel,
      unloadModel: vi.fn(async () => undefined),
    };
    const instance = new EmbeddedModels({ modelsDir: os.tmpdir(), getSidecar: () => sidecar as any });
    await expect(instance.ensureReady()).resolves.toBe(true);
    await expect(instance.chat({
      messages: [{ role: 'user', content: 'Plan a safe action' }],
      format: 'json',
      schema: { type: 'object', properties: { reply: { type: 'string' } } },
      options: { max_tokens: 128 },
    })).resolves.toEqual({ response: '{"reply":"ok"}' });
    expect(loadModel).toHaveBeenCalledWith('qwen2.5-0.5b');
    expect(chatWithModel).toHaveBeenCalledWith(
      [{ role: 'user', content: 'Plan a safe action' }],
      expect.objectContaining({ format: 'json', max_tokens: 128, schema: expect.any(Object) }),
    );
    await instance.unload(true);
    expect(sidecar.unloadModel).toHaveBeenCalledWith('qwen2.5-0.5b');
  });

  it('waits for Rust to finish validating an installed model before rejecting startup', async () => {
    const getModelDownloadStatus = vi.fn()
      .mockResolvedValueOnce({ model_id: 'qwen2.5-0.5b', status: 'verifying', received: 0, total: 0 })
      .mockResolvedValueOnce({ model_id: 'qwen2.5-0.5b', status: 'installed', received: 0, total: 0 });
    const loadModel = vi.fn(async () => undefined);
    const instance = new EmbeddedModels({ getSidecar: () => ({
      status: { state: 'ready', capabilities: ['models.qwen-chat'] },
      getModelDownloadStatus,
      loadModel,
    } as any) });

    await expect(instance.ensureReady()).resolves.toBe(true);
    expect(getModelDownloadStatus).toHaveBeenCalledTimes(2);
    expect(loadModel).toHaveBeenCalledWith('qwen2.5-0.5b');
  });

  it('keeps waiting when large ShowUI artifacts take longer than 30 seconds to verify', async () => {
    vi.useFakeTimers();
    try {
      let statusCalls = 0;
      const getModelDownloadStatus = vi.fn(async () => ({
        model_id: 'showui-2b',
        status: ++statusCalls <= 125 ? 'verifying' : 'installed',
        received: 0,
        total: 0,
      }));
      const instance = new EmbeddedModels({ getSidecar: () => ({
        status: { state: 'ready', capabilities: ['models.showui-vision'] },
        getModelDownloadStatus,
      } as any) });

      const verified = instance.getVerifiedModelStatus('showui-2b', true);
      await vi.advanceTimersByTimeAsync(31_250);
      await expect(verified).resolves.toBe('installed');
      expect(getModelDownloadStatus).toHaveBeenCalledTimes(126);
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for the Rust sidecar before deciding an installed model is missing', async () => {
    vi.useFakeTimers();
    let sidecarState = 'starting';
    const getModelDownloadStatus = vi.fn(async () => ({
      model_id: 'qwen2.5-0.5b', status: 'installed', received: 0, total: 0,
    }));
    const instance = new EmbeddedModels({ getSidecar: () => ({
      get status() { return { state: sidecarState, capabilities: ['models.qwen-chat'] }; },
      getModelDownloadStatus,
    } as any) });

    const status = instance.getVerifiedModelStatus('qwen2.5-0.5b', true);
    await vi.advanceTimersByTimeAsync(250);
    sidecarState = 'ready';
    await vi.advanceTimersByTimeAsync(250);

    await expect(status).resolves.toBe('installed');
    expect(getModelDownloadStatus).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('keeps model loaded when isChatOpen is true and rejects normal unload()', async () => {
    const instance = makeInstance(os.tmpdir());
    instance.setChatOpen(true);
    expect(instance.isChatActive()).toBe(true);

    // Unload normal deve ser ignorado enquanto chat aberto
    await instance.unload();
    expect(instance.isChatActive()).toBe(true);

    // Unload forçado (como shutdown) deve prosseguir
    await instance.unload(true);
    expect(instance.isReady).toBe(false);
  });

  it('loads ShowUI when the agent panel opens and unloads it after the panel closes', async () => {
    const loadModel = vi.fn(async () => undefined);
    const unloadModel = vi.fn(async () => undefined);
    const sidecar = {
      status: { state: 'ready', capabilities: ['models.showui-vision'] },
      getModelDownloadStatus: vi.fn(async () => ({ model_id: 'showui-2b', status: 'installed', received: 0, total: 0 })),
      loadModel,
      unloadModel,
    };
    const instance = new EmbeddedModels({ getSidecar: () => sidecar as any });

    await instance.getVerifiedModelStatus('showui-2b');
    expect(loadModel).not.toHaveBeenCalled();
    instance.setChatOpen(true);
    await vi.waitFor(() => expect(loadModel).toHaveBeenCalledWith('showui-2b'));
    instance.setChatOpen(false);
    await vi.waitFor(() => expect(unloadModel).toHaveBeenCalledWith('showui-2b'));
    await instance.unload(true);
  });

  it('allows unloading when chat is closed', async () => {
    const instance = makeInstance(os.tmpdir());
    instance.setChatOpen(true);
    instance.setChatOpen(false);
    expect(instance.isChatActive()).toBe(false);

    await expect(instance.unload()).resolves.toBeUndefined();
  });
});

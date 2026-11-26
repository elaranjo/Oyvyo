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

    const taskLease = instance.pinActiveTask();
    instance.touchActivity();
    instance.unpinActiveTask(taskLease);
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
    expect(loadModel).toHaveBeenCalledWith('qwen2.5-0.5b', { signal: expect.any(AbortSignal) });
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
    const sidecar = {
      status: { state: 'ready', capabilities: ['models.qwen-chat'] },
      getModelDownloadStatus,
      loadModel,
    };
    const instance = new EmbeddedModels({ getSidecar: () => sidecar as any });

    await expect(instance.ensureReady()).resolves.toBe(true);
    expect(getModelDownloadStatus).toHaveBeenCalledTimes(2);
    expect(loadModel).toHaveBeenCalledWith('qwen2.5-0.5b', { signal: expect.any(AbortSignal) });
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

  it('keeps installed ShowUI cold on panel open and loads only on an image request', async () => {
    const loadModel = vi.fn(async () => undefined);
    const unloadModel = vi.fn(async () => undefined);
    const sidecar = {
      status: { state: 'ready', capabilities: ['models.showui-vision'] },
      getModelDownloadStatus: vi.fn(async () => ({ model_id: 'showui-2b', status: 'installed', received: 0, total: 0 })),
      loadModel,
      unloadModel,
      analyzeWithVision: vi.fn(async () => '[0.73, 0.62]'),
    };
    const instance = new EmbeddedModels({ getSidecar: () => sidecar as any });

    await instance.getVerifiedModelStatus('showui-2b');
    expect(loadModel).not.toHaveBeenCalled();
    instance.setChatOpen(true);
    await Promise.resolve(); await Promise.resolve();
    expect(loadModel).not.toHaveBeenCalled();
    await expect(instance.analyzeImage('public-fixture','Find the public target')).resolves.toEqual({response:'[0.73, 0.62]'});
    expect(loadModel).toHaveBeenCalledWith('showui-2b', { signal: expect.any(AbortSignal) });
    expect(sidecar.analyzeWithVision).toHaveBeenCalledTimes(1);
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

describe('EmbeddedModels inference cancellation', () => {
  function fixture(chatWithModel = vi.fn<(...args: any[]) => Promise<string>>(async () => 'observed')) {
    const sidecar = { status: { state: 'ready', capabilities: ['models.qwen-chat','models.showui-vision','models.request-cancellation.v1'] },
      getModelDownloadStatus: vi.fn(async (model_id: string) => ({ model_id, status: 'installed', received: 0, total: 0 })),
      loadModel: vi.fn<(id: string, options: { signal: AbortSignal }) => Promise<void>>(async () => {}), unloadModel: vi.fn(async () => {}), chatWithModel,
      analyzeWithVision: vi.fn<(...args: any[]) => Promise<string>>(async () => '[0.3, 0.4]') };
    const model = new EmbeddedModels({ getSidecar: () => sidecar as any }); return { model, sidecar };
  }
  const request = { messages: [{ role: 'user' as const, content: 'Synthetic public evidence' }] };
  it.each(['reasoning', 'vision'])('does not claim %s release without its sidecar acknowledgment', async (kind) => {
    const { sidecar } = fixture();
    let available = true;
    const model = new EmbeddedModels({ getSidecar: () => available ? sidecar as any : undefined });
    if (kind === 'reasoning') expect(await model.ensureReady()).toBe(true);
    else { model.setChatOpen(true); await model.analyzeImage('public-fixture', 'Public target'); }
    available = false;
    await expect(model.unload(true)).rejects.toThrow('release is unconfirmed');
    expect(model.isReady).toBe(false);
    // A retry without the sidecar must not forget the unconfirmed native load.
    await expect(model.unload(true)).rejects.toThrow('release is unconfirmed');
    available = true;
    await expect(model.unload(true)).resolves.toBeUndefined();
    expect(sidecar.unloadModel).toHaveBeenCalledWith(kind === 'reasoning' ? 'qwen2.5-0.5b' : 'showui-2b');
  });
  it.each(['reasoning', 'vision'])('does not accept a replacement sidecar acknowledgment for a prior %s load', async (kind) => {
    const { model, sidecar } = fixture();
    const oldOwner = Symbol('old-process'), newOwner = Symbol('new-process'); let owner = oldOwner;
    Object.defineProperty(sidecar, 'modelLifecycleIdentity', { get: () => owner });
    if (kind === 'reasoning') expect(await model.ensureReady()).toBe(true);
    else { model.setChatOpen(true); await model.analyzeImage('public-fixture', 'Public target'); }
    owner = newOwner;
    if (kind === 'reasoning') expect(model.isReady).toBe(false);
    // A replacement may serve new work, but cannot acknowledge the old load.
    if (kind === 'reasoning') expect(await model.ensureReady()).toBe(true);
    else await model.analyzeImage('public-fixture', 'Another public target');
    await expect(model.unload(true)).rejects.toThrow('release is unconfirmed');
    await expect(model.unload(true)).rejects.toThrow('release is unconfirmed');
    owner = oldOwner;
    await expect(model.unload(true)).resolves.toBeUndefined();
  });
  it('reconciles an old owner only after its client supplies explicit retirement proof', async () => {
    const { model, sidecar } = fixture(); const oldOwner = Symbol('old-process'); let owner = oldOwner, confirmed = false;
    Object.defineProperty(sidecar, 'modelLifecycleIdentity', { get: () => owner });
    (sidecar as any).hasConfirmedModelRetirement = (candidate: symbol) => candidate === oldOwner && confirmed;
    expect(await model.ensureReady()).toBe(true); owner = Symbol('replacement'); expect(await model.ensureReady()).toBe(true);
    await expect(model.unload(true)).rejects.toThrow('release is unconfirmed');
    confirmed = true;
    await expect(model.unload(true)).resolves.toBeUndefined();
  });
  it('does not accept an unload reply after the sidecar process changes during release', async () => {
    const { model, sidecar } = fixture(); const oldOwner = Symbol('old-process'); let owner = oldOwner;
    Object.defineProperty(sidecar, 'modelLifecycleIdentity', { get: () => owner });
    expect(await model.ensureReady()).toBe(true);
    let finish!: () => void;
    sidecar.unloadModel.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    const release = model.unload(true); const rejected = expect(release).rejects.toThrow('release is unconfirmed');
    await vi.waitFor(() => expect(finish).toBeDefined()); owner = Symbol('replacement'); finish(); await rejected;
    owner = oldOwner; await model.unload(true);
  });
  it('rejects a load acknowledgment from a process replaced during preparation', async () => {
    const { model, sidecar } = fixture(); const oldOwner = Symbol('old-process'); let owner = oldOwner, finish!: () => void;
    Object.defineProperty(sidecar, 'modelLifecycleIdentity', { get: () => owner });
    sidecar.loadModel.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    const pending = model.ensureReady(); await vi.waitFor(() => expect(finish).toBeDefined());
    owner = Symbol('replacement'); finish(); expect(await pending).toBe(false); expect(model.isReady).toBe(false);
    owner = oldOwner; await model.unload(true);
  });
  it('does not replay queued reasoning or accept an old response after process replacement', async () => {
    let finish!: (value: string) => void;
    const calls = vi.fn().mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
    const { model, sidecar } = fixture(calls); const oldOwner = Symbol('old-process'); let owner = oldOwner;
    Object.defineProperty(sidecar, 'modelLifecycleIdentity', { get: () => owner });
    expect(await model.ensureReady()).toBe(true);
    const first = model.chat(request), firstRejected = expect(first).rejects.toThrow('process changed');
    await vi.waitFor(() => expect(finish).toBeDefined());
    const queued = model.chat(request), queuedRejected = expect(queued).rejects.toThrow('process changed');
    owner = Symbol('replacement'); finish('stale response'); await firstRejected; await queuedRejected;
    expect(calls).toHaveBeenCalledTimes(1);
    owner = oldOwner; await model.unload(true);
  });
  it('does not accept a visual response from a replaced process', async () => {
    const { model, sidecar } = fixture(); const oldOwner = Symbol('old-process'); let owner = oldOwner, finish!: (value: string) => void;
    Object.defineProperty(sidecar, 'modelLifecycleIdentity', { get: () => owner });
    sidecar.analyzeWithVision.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
    model.setChatOpen(true);
    const pending = model.analyzeImage('public-fixture', 'Public target'); const rejected = expect(pending).rejects.toThrow('process changed');
    await vi.waitFor(() => expect(finish).toBeDefined()); owner = Symbol('replacement'); finish('stale response'); await rejected;
    owner = oldOwner; await model.unload(true);
  });
  it('does not let an older visual unload acknowledgment clear a newer load', async () => {
    const { sidecar } = fixture(); let available = true, finishOldUnload!: () => void;
    const model = new EmbeddedModels({ getSidecar: () => available ? sidecar as any : undefined });
    model.setChatOpen(true); await model.analyzeImage('public-fixture', 'First target');
    sidecar.unloadModel.mockImplementationOnce(() => new Promise<void>(resolve => { finishOldUnload = resolve; }));
    model.setChatOpen(false); model.setChatOpen(true);
    await model.analyzeImage('public-fixture', 'Second target');
    finishOldUnload(); await Promise.resolve(); await Promise.resolve();
    available = false;
    await expect(model.unload(true)).rejects.toThrow('release is unconfirmed');
    available = true; await model.unload(true);
  });
  it('rejects a queued cancellation without dispatch while preserving serial order for other calls', async () => {
    let release!: (value: string) => void;
    const calls = vi.fn().mockImplementationOnce(() => new Promise<string>(resolve => { release = resolve; })).mockResolvedValue('next');
    const { model, sidecar } = fixture(calls); await model.ensureReady();
    try {
      const first = model.chat(request); await vi.waitFor(() => expect(calls).toHaveBeenCalledTimes(1));
      const abort = new AbortController(); const canceled = model.chat({ ...request, signal: abort.signal });
      const rejected = expect(canceled).rejects.toMatchObject({ name: 'AbortError' }); abort.abort(); await rejected;
      const third = model.chat(request); expect(calls).toHaveBeenCalledTimes(1);
      release('first'); await first; await third;
      expect(await (model as any).inferenceQueue).toBeUndefined();
      expect(sidecar.chatWithModel).toHaveBeenCalledTimes(2);
    } finally { await model.unload(true); }
  });
  it('snapshots queued evidence and refuses oversized retention before any RPC', async () => {
    let release!: (value: string) => void;
    const calls = vi.fn().mockImplementationOnce(() => new Promise<string>(resolve => { release = resolve; })).mockResolvedValue('next');
    const { model } = fixture(calls); await model.ensureReady();
    try {
      await expect(model.chat({ messages: [{ role: 'user', content: 'x'.repeat(512 * 1024 + 1) }] })).rejects.toThrow('bounded contract');
      await expect(model.chat({ ...request, schema: { description: 'x'.repeat(16 * 1024 + 1) } })).rejects.toThrow('bounded contract');
      expect(calls).not.toHaveBeenCalled();
      const first = model.chat(request); await vi.waitFor(() => expect(calls).toHaveBeenCalledTimes(1));
      const mutable = { messages: [{ role: 'user' as const, content: 'Original public facts' }], schema: { type: 'object', description: 'Original schema' } };
      const queued = model.chat(mutable); mutable.messages[0].content = 'MUTATED_PRIVATE_SENTINEL'; mutable.schema.description = 'MUTATED_PRIVATE_SENTINEL';
      release('first'); await first; await queued;
      expect(calls.mock.calls[1][0][0].content).toBe('Original public facts');
      expect(calls.mock.calls[1][1].schema.description).toBe('Original schema');
      expect(JSON.stringify(calls.mock.calls)).not.toContain('MUTATED_PRIVATE_SENTINEL');
    } finally { await model.unload(true); }
  });
  it('forwards an in-flight signal and waits for SDK settlement before the next inference', async () => {
    let rejectNative!: (error: Error) => void; let signal!: AbortSignal;
    const calls = vi.fn().mockImplementationOnce((_messages, options) => { signal = options.signal; return new Promise((_resolve, reject) => { rejectNative = reject; }); }).mockResolvedValue('next');
    const { model } = fixture(calls); await model.ensureReady();
    try {
      const abort = new AbortController(); const first = model.chat({ ...request, signal: abort.signal });
      const rejected = expect(first).rejects.toMatchObject({ name: 'AbortError' });
      await vi.waitFor(() => expect(calls).toHaveBeenCalledTimes(1)); abort.abort();
      expect(signal.aborted).toBe(true); const second = model.chat(request); await Promise.resolve();
      expect(calls).toHaveBeenCalledTimes(1);
      rejectNative(new DOMException('Native request settled after cancel', 'AbortError')); await rejected; await second;
      expect(calls).toHaveBeenCalledTimes(2);
    } finally { await model.unload(true); }
  });
  it('detaches queued caller cancellation immediately but bounds retired queue entries until drained', async () => {
    let finish!: (value: string) => void;
    const calls = vi.fn().mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; })).mockResolvedValue('fresh');
    const { model } = fixture(calls); await model.ensureReady();
    const first = model.chat(request);
    await vi.waitFor(() => expect(calls).toHaveBeenCalledTimes(1));
    try {
      for (let index = 0; index < 7; index++) {
        const abort = new AbortController();
        const remove = vi.spyOn(abort.signal, 'removeEventListener');
        const pending = model.chat({ ...request, schema: { type: 'object' }, signal: abort.signal });
        const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        abort.abort(); await rejected;
        expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
      }
      await expect(model.chat(request)).rejects.toThrow('queue is full');
      expect(calls).toHaveBeenCalledTimes(1);
      finish('first'); await first; await (model as any).inferenceQueue;
      expect((await model.chat(request)).response).toBe('fresh');
      expect(calls).toHaveBeenCalledTimes(2);
    } finally { finish('cleanup'); await first; await model.unload(true); }
  });
  it('bounds retained reasoning calls and cancels all of them before forced unload', async () => {
    const calls = vi.fn((_messages, options) => new Promise<string>((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')), { once: true })));
    const { model, sidecar } = fixture(calls); await model.ensureReady();
    const pending = Array.from({ length: 8 }, () => model.chat(request)); const settled = Promise.allSettled(pending);
    await expect(model.chat(request)).rejects.toThrow('queue is full');
    await model.unload(true); expect((await settled).every(result => result.status === 'rejected')).toBe(true);
    expect(calls).toHaveBeenCalledTimes(1); expect(sidecar.unloadModel).toHaveBeenCalledTimes(2);
  });
  it('invalidates an old preparation without clearing or resurrecting a newer initialization', async () => {
    const { model, sidecar } = fixture(); let oldReady!: (value: any) => void; let newReady!: (value: any) => void;
    sidecar.getModelDownloadStatus.mockImplementationOnce(() => new Promise(resolve => { oldReady = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { newReady = resolve; }));
    const old = model.ensureReady(); await vi.waitFor(() => expect(sidecar.getModelDownloadStatus).toHaveBeenCalledTimes(1));
    await model.unload(true);
    const fresh = model.ensureReady(); await vi.waitFor(() => expect(sidecar.getModelDownloadStatus).toHaveBeenCalledTimes(2));
    oldReady({ status: 'installed' }); expect(await old).toBe(false);
    const sameFresh = model.ensureReady(); await Promise.resolve();
    expect(sidecar.getModelDownloadStatus).toHaveBeenCalledTimes(2);
    newReady({ status: 'installed' }); expect(await fresh).toBe(true); expect(await sameFresh).toBe(true);
    expect(sidecar.loadModel).toHaveBeenCalledTimes(1); await model.unload(true);
  });
  it('blocks new work during coalesced release and never reloads vision from stale preparation', async () => {
    const { model, sidecar } = fixture(); await model.ensureReady(); const taskLease = model.pinActiveTask();
    let visualReady!: (value: any) => void;
    sidecar.getModelDownloadStatus.mockImplementationOnce(() => new Promise(resolve => { visualReady = resolve; }));
    const pending = model.analyzeImage('public-fixture', 'Public target'); const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(visualReady).toBeDefined());
    let finish!: () => void; const held = new Promise<void>(resolve => { finish = resolve; });
    sidecar.unloadModel.mockImplementation(() => held);
    const one = model.unload(true), two = model.unload(true);
    await vi.waitFor(() => expect(sidecar.unloadModel).toHaveBeenCalledTimes(2));
    expect(model.isReady).toBe(false); expect(await model.ensureReady()).toBe(false);
    await expect(model.chat(request)).rejects.toThrow('releasing');
    await expect(model.analyzeImage('public-fixture', 'Target')).rejects.toThrow('releasing');
    finish(); await one; await two;
    visualReady({ status: 'installed' }); await rejected;
    expect(sidecar.loadModel).toHaveBeenCalledTimes(1); expect(sidecar.analyzeWithVision).not.toHaveBeenCalled();
    model.unpinActiveTask(taskLease); await model.unload(true);
  });
  it('settles cancelled visual metadata before its reply and never uploads or loads late', async () => {
    const { model, sidecar } = fixture(); const taskLease = model.pinActiveTask();
    let reply!: (value: any) => void;
    sidecar.getModelDownloadStatus.mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
    const abort = new AbortController();
    const pending = model.analyzeImage('public-fixture', 'Public target', undefined, { signal: abort.signal });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError', message: 'Model request cancelled' });
    await vi.waitFor(() => expect(reply).toBeDefined());
    abort.abort(new Error('PRIVATE_REASON_SENTINEL')); await rejected;
    expect((model as any).visionControllers.size).toBe(0);
    expect((model as any).inferenceControllers.size).toBe(0);
    reply({ status: 'installed' }); await Promise.resolve(); await Promise.resolve();
    expect(model.getModelStatus('showui-2b')).toBe('missing');
    expect(sidecar.loadModel).not.toHaveBeenCalled(); expect(sidecar.analyzeWithVision).not.toHaveBeenCalled();
    model.unpinActiveTask(taskLease); await model.unload(true);
  });
  it.each(['starting', 'verifying'])('clears the %s preparation timer on abort without another status RPC', async phase => {
    vi.useFakeTimers();
    const { model, sidecar } = fixture(); const taskLease = model.pinActiveTask();
    if (phase === 'starting') sidecar.status.state = 'starting';
    else sidecar.getModelDownloadStatus.mockResolvedValue({ status: 'verifying' } as any);
    const abort = new AbortController();
    try {
      const pending = model.analyzeImage('public-fixture', 'Target', undefined, { signal: abort.signal });
      const rejected = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
      await vi.advanceTimersByTimeAsync(1);
      expect(vi.getTimerCount()).toBe(1);
      abort.abort(new DOMException('PRIVATE_DEADLINE', 'TimeoutError')); await rejected;
      expect(vi.getTimerCount()).toBe(0);
      sidecar.status.state = 'ready'; await vi.advanceTimersByTimeAsync(1000);
      expect(sidecar.getModelDownloadStatus).toHaveBeenCalledTimes(phase === 'starting' ? 0 : 1);
      expect(sidecar.loadModel).not.toHaveBeenCalled(); expect(sidecar.analyzeWithVision).not.toHaveBeenCalled();
    } finally { model.unpinActiveTask(taskLease); await model.unload(true); vi.useRealTimers(); }
  });
  it('does not let cached visual metadata start a competing load during text readiness', async () => {
    const sidecar = {status:{state:'ready',capabilities:['models.qwen-chat','models.showui-vision']},
      getModelDownloadStatus:vi.fn(async(model_id:string)=>({model_id,status:'installed'})),
      loadModel:vi.fn(async(model_id:string)=>{if(model_id==='showui-2b')throw new Error('Unrequested competing visual load');}),
      unloadModel:vi.fn(async()=>undefined)};
    const model = new EmbeddedModels({getSidecar:()=>sidecar as any});
    await model.getVerifiedModelStatus('showui-2b');
    model.setChatOpen(true);model.setChatOpen(false);model.setChatOpen(true);
    await expect(model.ensureReady()).resolves.toBe(true);
    expect(sidecar.loadModel.mock.calls.map(([id])=>id)).toEqual(['qwen2.5-0.5b']);
    expect(sidecar.getModelDownloadStatus.mock.calls.filter(([id])=>id==='showui-2b')).toHaveLength(1);
    await model.unload(true);
  });
  it('keeps preparation owned by an active task when the panel closes, then cancels at final unpin', async () => {
    const { model, sidecar } = fixture(); const taskLease = model.pinActiveTask();
    let reply!: (value: any) => void;
    sidecar.getModelDownloadStatus.mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
    const pending = model.analyzeImage('public-fixture', 'Target');
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(reply).toBeDefined()); model.setChatOpen(false);
    expect(sidecar.unloadModel).not.toHaveBeenCalled();
    expect((model as any).visionControllers.size).toBe(1);
    model.unpinActiveTask(taskLease); await rejected;
    reply({ status: 'installed' }); await Promise.resolve(); await Promise.resolve();
    expect(sidecar.loadModel).not.toHaveBeenCalled(); expect(sidecar.analyzeWithVision).not.toHaveBeenCalled();
    await model.unload(true);
  });
  it('awaits an already dispatched native load on cancellation and rejects before image transport', async () => {
    const { model, sidecar } = fixture(); const taskLease = model.pinActiveTask();
    let finishLoad!: () => void;
    sidecar.loadModel.mockImplementationOnce(() => new Promise<void>(resolve => { finishLoad = resolve; }));
    const abort = new AbortController(); let settled = false;
    const pending = model.analyzeImage('public-fixture', 'Target', undefined, { signal: abort.signal });
    void pending.then(() => { settled = true; }, () => { settled = true; });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(finishLoad).toBeDefined()); abort.abort();
    await Promise.resolve(); expect(settled).toBe(false);
    finishLoad(); await rejected; expect(sidecar.analyzeWithVision).not.toHaveBeenCalled();
    model.unpinActiveTask(taskLease); await model.unload(true);
  });
  it('cancels a dispatched visual load before image transport', async () => {
    const { model, sidecar } = fixture(); const taskLease = model.pinActiveTask();
    let nativeSignal: AbortSignal | undefined;
    sidecar.loadModel.mockImplementationOnce((id, options) => new Promise<void>((_resolve, reject) => {
      expect(id).toBe('showui-2b'); nativeSignal = options.signal;
      nativeSignal!.addEventListener('abort', () => reject(new DOMException('Native load cancelled', 'AbortError')), { once: true });
    }));
    const abort = new AbortController();
    const pending = model.analyzeImage('public-fixture', 'Public target', undefined, { signal: abort.signal });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(nativeSignal).toBeDefined()); abort.abort(); await rejected;
    expect(nativeSignal!.aborted).toBe(true); expect(sidecar.analyzeWithVision).not.toHaveBeenCalled();
    model.unpinActiveTask(taskLease); await model.unload(true);
  });
  it('cancels reasoning startup on force release without enabling readiness', async () => {
    const { model, sidecar } = fixture(); let nativeSignal: AbortSignal | undefined;
    sidecar.loadModel.mockImplementationOnce((id, options) => new Promise<void>((_resolve, reject) => {
      expect(id).toBe('qwen2.5-0.5b'); nativeSignal = options.signal;
      nativeSignal!.addEventListener('abort', () => reject(new DOMException('Native load cancelled', 'AbortError')), { once: true });
    }));
    const ready = model.ensureReady(); await vi.waitFor(() => expect(nativeSignal).toBeDefined());
    sidecar.unloadModel.mockImplementation(async () => { expect(nativeSignal!.aborted).toBe(true); });
    await model.unload(true); expect(await ready).toBe(false); expect(model.isReady).toBe(false);
  });
  it('cancels one readiness owner without cancelling the shared native load', async () => {
    const { model, sidecar } = fixture(); let release!: () => void; let nativeSignal!: AbortSignal;
    sidecar.loadModel.mockImplementationOnce((id, options) => { expect(id).toBe('qwen2.5-0.5b'); nativeSignal = options.signal; return new Promise<void>(resolve => { release = resolve; }); });
    const a = new AbortController(), b = new AbortController();
    const first = model.ensureReady({ signal: a.signal }), second = model.ensureReady({ signal: b.signal });
    const rejected = expect(first).rejects.toMatchObject({ name: 'AbortError', message: 'Model request cancelled' });
    await vi.waitFor(() => expect(release).toBeDefined()); a.abort(new Error('PRIVATE_READINESS_REASON')); await rejected;
    expect(nativeSignal.aborted).toBe(false); expect(sidecar.loadModel).toHaveBeenCalledTimes(1);
    release(); expect(await second).toBe(true); expect(model.isReady).toBe(true); await model.unload(true);
  });
  it('awaits the last cancelled load and fences a subsequent caller until its terminal settlement', async () => {
    const { model, sidecar } = fixture(); let release!: () => void; let nativeSignal!: AbortSignal;
    sidecar.loadModel.mockImplementationOnce((id, options) => { expect(id).toBe('qwen2.5-0.5b'); nativeSignal = options.signal; return new Promise<void>(resolve => { release = resolve; }); });
    const abort = new AbortController(); let settled = false;
    const first = model.ensureReady({ signal: abort.signal }); void first.then(() => { settled = true; }, () => { settled = true; });
    const rejected = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(release).toBeDefined()); abort.abort(); await Promise.resolve();
    expect(nativeSignal.aborted).toBe(true); expect(settled).toBe(false);
    const next = model.ensureReady(); await Promise.resolve(); expect(sidecar.loadModel).toHaveBeenCalledTimes(1);
    release(); await rejected; expect(await next).toBe(true); expect(sidecar.loadModel).toHaveBeenCalledTimes(2); await model.unload(true);
  });
  it('preserves an initialize caller without a signal and closes deadline metadata for another caller', async () => {
    const { model, sidecar } = fixture(); let release!: () => void; let nativeSignal!: AbortSignal;
    sidecar.loadModel.mockImplementationOnce((id, options) => { expect(id).toBe('qwen2.5-0.5b'); nativeSignal = options.signal; return new Promise<void>(resolve => { release = resolve; }); });
    const startup = model.initialize(), abort = new AbortController();
    const pending = model.ensureReady({ signal: abort.signal });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'TimeoutError', message: 'Model request deadline exceeded' });
    await vi.waitFor(() => expect(release).toBeDefined()); abort.abort(new DOMException('PRIVATE_DEADLINE', 'TimeoutError')); await rejected;
    expect(nativeSignal.aborted).toBe(false); release(); expect(await startup).toBe(true); await model.unload(true);
  });
  it('rejects a pre-aborted readiness call before status/load and bounds live readiness waits', async () => {
    const { model, sidecar } = fixture(); const pre = new AbortController(); pre.abort();
    await expect(model.ensureReady({ signal: pre.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(sidecar.getModelDownloadStatus).not.toHaveBeenCalled();
    sidecar.loadModel.mockImplementationOnce((id, options) => { expect(id).toBe('qwen2.5-0.5b'); return new Promise<void>((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true })); });
    const controllers = Array.from({ length: 32 }, () => new AbortController());
    const calls = controllers.map(controller => model.ensureReady({ signal: controller.signal })), results = Promise.allSettled(calls);
    await vi.waitFor(() => expect(sidecar.loadModel).toHaveBeenCalledTimes(1));
    await expect(model.ensureReady()).rejects.toThrow('readiness queue is full');
    for (const controller of controllers) controller.abort();
    expect((await results).every(result => result.status === 'rejected')).toBe(true);
    expect(model.isReady).toBe(false); expect(await model.ensureReady()).toBe(true); await model.unload(true);
  });
  it('reports unconfirmed release and disables readiness instead of claiming freed resources', async () => {
    const { model, sidecar } = fixture(); await model.ensureReady();
    sidecar.unloadModel.mockRejectedValueOnce(new Error('Native release failed'));
    await expect(model.unload(true)).rejects.toThrow('release is unconfirmed');
    expect(model.isReady).toBe(false); expect(model.getIsInitialized()).toBe(false);
    await model.unload(true);
  });
  it('does not unload a pinned task when the panel is closed without force', async () => {
    const { model, sidecar } = fixture(); await model.ensureReady(); const taskLease = model.pinActiveTask();
    await model.unload(); expect(sidecar.unloadModel).not.toHaveBeenCalled();
    model.unpinActiveTask(taskLease); await model.unload(true);
  });
  it('keeps another task pinned through duplicate and foreign cleanup, including a pending visual preparation', async () => {
    const { model, sidecar } = fixture();
    const first = model.pinActiveTask(), second = model.pinActiveTask();
    const foreignModel = fixture().model, foreign = foreignModel.pinActiveTask();
    let reply!: (value: any) => void;
    sidecar.getModelDownloadStatus.mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
    const pending = model.analyzeImage('public-fixture', 'Public target');
    await vi.waitFor(() => expect(reply).toBeDefined());
    model.unpinActiveTask(first); model.unpinActiveTask(first); model.unpinActiveTask(foreign);
    model.setChatOpen(false); await model.unload();
    expect(sidecar.unloadModel).not.toHaveBeenCalled();
    expect((model as any).visionControllers.size).toBe(1);
    reply({ status: 'installed' }); await expect(pending).resolves.toEqual({ response: '[0.3, 0.4]' });
    expect(sidecar.analyzeWithVision).toHaveBeenCalledTimes(1);
    model.unpinActiveTask(second); expect(sidecar.unloadModel).toHaveBeenCalledTimes(1);
    const next = model.pinActiveTask(); model.unpinActiveTask(second); await model.unload();
    expect(sidecar.unloadModel).toHaveBeenCalledTimes(1);
    model.unpinActiveTask(next); foreignModel.unpinActiveTask(foreign);
    await model.unload(true); await foreignModel.unload(true);
  });
  it('bounds task leases and conserves ownership through forced model release', async () => {
    const { model, sidecar } = fixture();
    const leases = Array.from({ length: 32 }, () => model.pinActiveTask());
    expect(() => model.pinActiveTask()).toThrow('task capacity reached');
    await model.unload(true); sidecar.unloadModel.mockClear();
    for (const lease of leases.slice(0, -1)) model.unpinActiveTask(lease);
    await model.unload(); expect(sidecar.unloadModel).not.toHaveBeenCalled();
    model.unpinActiveTask(leases[31]); expect(sidecar.unloadModel).toHaveBeenCalledTimes(1);
    model.unpinActiveTask(leases[31]); expect(sidecar.unloadModel).toHaveBeenCalledTimes(1);
    await model.unload(true);
  });
  it('forwards image generate cancellation and drops a visual response that races with abort', async () => {
    const { model, sidecar } = fixture(); await model.ensureReady(); const taskLease = model.pinActiveTask();
    const abort = new AbortController();
    sidecar.analyzeWithVision.mockImplementation(async (_image, _prompt, _mode, options) => { expect(options.signal.aborted).toBe(false); abort.abort(); return '[0.3, 0.4]'; });
    try {
      await expect(model.generate({ prompt: 'Public target', images: ['public-fixture'], signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
      expect(sidecar.analyzeWithVision).toHaveBeenCalledTimes(1);
    } finally { model.unpinActiveTask(taskLease); await model.unload(true); }
  });
});


describe('EmbeddedModels visual admission', () => {
  function visualFixture() {
    const sidecar = {
      status: { state: 'ready' },
      getModelDownloadStatus: vi.fn(async () => ({ status: 'installed' })),
      loadModel: vi.fn(async () => undefined), unloadModel: vi.fn(async () => undefined),
      analyzeWithVision: vi.fn(async () => 'auxiliary observation'),
    };
    const model = new EmbeddedModels({ getSidecar: () => sidecar as any });
    // Task ownership permits on-demand vision without triggering panel warmup.
    const lease = model.pinActiveTask();
    return { model, sidecar, lease };
  }

  it('bounds screenshots during preparation, refuses overflow before metadata and recovers after abort', async () => {
    const { model, sidecar } = visualFixture();
    const settlements: Array<(status: { status: string }) => void> = [];
    sidecar.getModelDownloadStatus.mockImplementation(() => new Promise(resolve => { settlements.push(resolve); }));
    const controllers = Array.from({ length: 4 }, () => new AbortController());
    const pending = controllers.map(controller => model.analyzeImage('public-image', 'Public target', undefined, { signal: controller.signal }));
    const rejected = pending.map(p => expect(p).rejects.toMatchObject({ name: 'AbortError' }));
    await expect(model.analyzeImage('extra-image', 'Public target')).rejects.toThrow('vision queue is full');
    expect(sidecar.getModelDownloadStatus).toHaveBeenCalledTimes(4);
    for (const controller of controllers) controller.abort();
    await Promise.all(rejected);
    expect((model as any).visionControllers.size).toBe(0);
    expect(sidecar.loadModel).not.toHaveBeenCalled(); expect(sidecar.analyzeWithVision).not.toHaveBeenCalled();
    sidecar.getModelDownloadStatus.mockResolvedValue({ status: 'installed' });
    await expect(model.analyzeImage('next-image', 'Public target')).resolves.toEqual({ response: 'auxiliary observation' });
    for (const settle of settlements) settle({ status: 'installed' });
    await model.unload(true);
  });

  it.each([
    ['', 'Public target'], ['x'.repeat(7 * 1024 * 1024 + 1), 'Public target'],
    ['public-image', ' '], ['public-image', 'á'.repeat(8193)],
    ['á'.repeat(7 * 1024 * 512 + 1), 'Public target'],
  ])('refuses an invalid or oversized visual input before preparation (%#)', async (image, prompt) => {
    const { model, sidecar } = visualFixture();
    await expect(model.analyzeImage(image, prompt)).rejects.toThrow('vision input exceeds');
    expect(sidecar.getModelDownloadStatus).not.toHaveBeenCalled(); expect(sidecar.loadModel).not.toHaveBeenCalled();
    await expect(model.analyzeImage('next-image', 'Public target')).resolves.toEqual({ response: 'auxiliary observation' });
    await model.unload(true);
  });

  it('holds visual capacity until in-flight cancellation settles, without unloading another task', async () => {
    const { model, sidecar } = visualFixture();
    let settle!: (value: string) => void;
    sidecar.analyzeWithVision.mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    const abort = new AbortController();
    const first = model.analyzeImage('first-image', 'Public target', undefined, { signal: abort.signal });
    const rejected = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(sidecar.analyzeWithVision).toHaveBeenCalledTimes(1));
    abort.abort();
    const remaining = Array.from({ length: 3 }, () => model.analyzeImage('other-image', 'Public target'));
    await expect(model.analyzeImage('extra-image', 'Public target')).rejects.toThrow('vision queue is full');
    await Promise.all(remaining);
    await model.unload(); expect(sidecar.unloadModel).not.toHaveBeenCalled();
    settle('late response'); await rejected;
    await expect(model.analyzeImage('next-image', 'Public target')).resolves.toEqual({ response: 'auxiliary observation' });
    await model.unload(true);
  });

  it('releases admission after native failure and force-unload aborts every pending image', async () => {
    const { model, sidecar } = visualFixture();
    sidecar.analyzeWithVision.mockRejectedValueOnce(new Error('fixture failure'));
    await expect(model.analyzeImage('image', 'Public target')).rejects.toThrow('fixture failure');
    sidecar.getModelDownloadStatus.mockImplementation(() => new Promise(() => undefined));
    const pending = Array.from({ length: 4 }, () => model.analyzeImage('image', 'Public target'));
    const rejected = pending.map(p => expect(p).rejects.toMatchObject({ name: 'AbortError' }));
    await model.unload(true); await Promise.all(rejected);
    expect((model as any).visionControllers.size).toBe(0);
    sidecar.getModelDownloadStatus.mockResolvedValue({ status: 'installed' });
    await expect(model.analyzeImage('next-image', 'Public target')).resolves.toEqual({ response: 'auxiliary observation' });
    await model.unload(true);
  });
});

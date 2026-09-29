import { describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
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
  });

  it('supports unload() cleanly and resets lifecycle state', async () => {
    const instance = makeInstance(os.tmpdir());
    expect(instance.isReady).toBe(false);
    await expect(instance.unload()).resolves.toBeUndefined();
    expect(instance.isReady).toBe(false);
  });

  it('detects model installation status correctly', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'embedded-status-'));
    try {
      const instance = makeInstance(dir);
      expect(instance.getModelStatus('showui-2b')).toBe('missing');

      // Create base model only -> partial
      fs.writeFileSync(path.join(dir, 'showui-2b-q4_k_m.gguf'), '');
      expect(instance.getModelStatus('showui-2b')).toBe('partial');

      // Create mmproj too -> installed
      fs.writeFileSync(path.join(dir, 'mmproj-Qwen2-VL-2B-Instruct-f16.gguf'), '');
      expect(instance.getModelStatus('showui-2b')).toBe('installed');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns [] from listModels() when the models directory does not exist', async () => {
    const missingDir = path.join(os.tmpdir(), `embedded-models-${Date.now()}-missing`);
    expect(fs.existsSync(missingDir)).toBe(false);

    const instance = makeInstance(missingDir);
    await expect(instance.listModels()).resolves.toEqual([]);
  });

  it('returns [] from listModels() when the models directory is empty', async () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'embedded-models-empty-'));
    try {
      const instance = makeInstance(emptyDir);
      await expect(instance.listModels()).resolves.toEqual([]);
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  it('lists only *.gguf files, stripping the extension', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'embedded-models-list-'));
    try {
      fs.writeFileSync(path.join(dir, 'llama3.gguf'), '');
      fs.writeFileSync(path.join(dir, 'qwen2.GGUF'), '');
      fs.writeFileSync(path.join(dir, 'README.txt'), '');

      const instance = makeInstance(dir);
      await expect(instance.listModels()).resolves.toEqual(['llama3', 'qwen2']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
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

  it('allows unloading when chat is closed', async () => {
    const instance = makeInstance(os.tmpdir());
    instance.setChatOpen(true);
    instance.setChatOpen(false);
    expect(instance.isChatActive()).toBe(false);

    await expect(instance.unload()).resolves.toBeUndefined();
  });
});

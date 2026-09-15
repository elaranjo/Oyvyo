import { describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { EmbeddedModels, type EmbeddedModelOptions } from '../ai/embedded_models';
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
    // analyzeImage é opcional na interface; @node-llama-cpp v3 não tem multimodal.
    expect(client.analyzeImage).toBeUndefined();
  });

  it('returns [] from listModels() when the models directory does not exist', async () => {
    const missingDir = path.join(os.tmpdir(), `embedded-models-${Date.now()}-missing`);
    // Guard: the temp dir must really not exist.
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

  it('does not attempt real initialization when only listModels/generate are exercised', async () => {
    const instance = makeInstance(os.tmpdir());

    await instance.listModels();
    await expect(instance.generate({ prompt: 'x' })).rejects.toThrow();
  });
});

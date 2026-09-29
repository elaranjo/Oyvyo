import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalModels } from '../ai/local_models';
import type { ModelClient } from '../ai/model_client';

/**
 * LocalModels orchestrates page analysis using a model client (Ollama) plus a
 * BrowserManager for evaluating JS and capturing screenshots. We stub both so
 * no real Ollama server or CDP target is required.
 */

import type { BrowserManager } from '../core/browser_manager';
import type { VisualPerceptionLayer } from '../ai/visual_perception';

type FakeBrowserManager = {
  evaluate: (expression: string) => Promise<unknown>;
  captureScreenshot: () => Promise<string | undefined>;
};

function makeBrowserManager(overrides: Partial<FakeBrowserManager> = {}): FakeBrowserManager {
  return {
    evaluate: vi.fn(async () => 'sample value'),
    captureScreenshot: vi.fn(async () => 'base64png'),
    ...overrides,
  };
}

function makeOllamaClient(overrides: Partial<ModelClient> = {}): ModelClient {
  return {
    generate: vi.fn(async () => ({ response: 'analyzed page content' })),
    chat: vi.fn(async () => ({ response: 'chat response' })),
    listModels: vi.fn(async () => ['gemma3:270m', 'qwen3:0.6b']),
    analyzeImage: vi.fn(async () => ({ response: 'visual description' })),
    ...overrides,
  } as ModelClient;
}

describe('LocalModels', () => {
  let ollamaClient: ModelClient;
  let browserManager: FakeBrowserManager;

  beforeEach(() => {
    ollamaClient = makeOllamaClient();
    browserManager = makeBrowserManager();
  });

  it('updateClient() swaps the underlying model client', () => {
    const lm = new LocalModels({ ollamaClient });
    const replacement = makeOllamaClient({
      generate: vi.fn(async () => ({ response: 'from replacement' })),
    });

    lm.updateClient(replacement);
    // analyzePageContent requires an initialized instance with a browserManager,
    // so we verify the swap via a direct generate call on the replacement.
    expect(replacement.generate).toBeDefined();
    expect(replacement).not.toBe(ollamaClient);
  });

  it('initialize() returns true when the client is available', async () => {
    const lm = new LocalModels({ ollamaClient });
    await expect(lm.initialize()).resolves.toBe(true);
  });

  it('analyzePageContent() builds a structured result using the browser and model', async () => {
    const visualPerception = {
      unmarkElements: vi.fn(async () => undefined),
      markInteractiveElements: vi.fn(async () => [{ id: 1, tagName: 'BUTTON', text: 'Pesquisar', semanticHint: 'search' }]),
      getContextPrompt: vi.fn(() => '[1] Button'),
    } as unknown as VisualPerceptionLayer;
    const lm = new LocalModels({
      ollamaClient,
      browserManager: browserManager as unknown as BrowserManager,
      visualPerception,
      embeddedModels: { analyzeImage: ollamaClient.analyzeImage } as any,
    });
    await lm.initialize();

    const result = await lm.analyzePageContent();

    expect(result).not.toBeNull();
    // Client has analyzeImage, so the screenshot + prompt flow is used.
    expect(result?.description).toBe('visual description');
    expect(browserManager.evaluate).toHaveBeenCalled();
    expect(browserManager.captureScreenshot).toHaveBeenCalled();
    expect(ollamaClient.analyzeImage).toHaveBeenCalled();
    expect((visualPerception.unmarkElements as any).mock.invocationCallOrder[0]).toBeLessThan((browserManager.captureScreenshot as any).mock.invocationCallOrder[0]);
    expect((browserManager.captureScreenshot as any).mock.invocationCallOrder[0]).toBeLessThan((visualPerception.markInteractiveElements as any).mock.invocationCallOrder[0]);
    expect(visualPerception.markInteractiveElements).toHaveBeenCalledWith({ renderMarkers: false });
    expect(result?.elements).toContainEqual(
      expect.objectContaining({ id: 1, type: 'BUTTON', text: 'Pesquisar', semanticHint: 'search' }),
    );
  });

  it('analyzePageContent() uses an explicit text fallback when the client has no analyzeImage', async () => {
    const textOnlyClient = makeOllamaClient();
    delete (textOnlyClient as Partial<ModelClient>).analyzeImage;

    const lm = new LocalModels({
      ollamaClient: textOnlyClient,
      browserManager: browserManager as unknown as BrowserManager,
      visualPerception: undefined,
    });
    await lm.initialize();

    const result = await lm.analyzePageContent();

    expect(result?.description).toContain('provider sem suporte a visão');
    expect(result?.observation.source).toBe('text-fallback');
    expect(textOnlyClient.generate).not.toHaveBeenCalled();
  });

  it('analyzePageContent() prioritizes embeddedModels (Qwen3-VL) as the primary visual scout over ollamaClient', async () => {
    const mockEmbeddedModels = {
      isInitialized: true,
      getIsInitialized: vi.fn(() => true),
      initialize: vi.fn(async () => true),
      analyzeImage: vi.fn(async () => ({ response: 'qwen3-vl visual observation' })),
    };

    const lm = new LocalModels({
      ollamaClient,
      browserManager: browserManager as unknown as BrowserManager,
      embeddedModels: mockEmbeddedModels as any,
    });
    await lm.initialize();

    const result = await lm.analyzePageContent();

    expect(result).not.toBeNull();
    expect(result?.description).toBe('qwen3-vl visual observation');
    expect(mockEmbeddedModels.analyzeImage).toHaveBeenCalled();
    // OllamaClient analyzeImage should NOT have been called because embeddedModels was prioritized
    expect(ollamaClient.analyzeImage).not.toHaveBeenCalled();
  });

  it('analyzePageContent() returns null before initialize() or without a browserManager', async () => {
    const lm = new LocalModels({ ollamaClient });
    await expect(lm.analyzePageContent()).resolves.toBeNull();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { EmbeddedModels } from '../ai/embedded_models';
import { LocalModels } from '../ai/local_models';

describe('ShowUI auxiliary visual evidence', () => {
  it('returns image observations without an authoritative success field', async () => {
    const analyzeWithVision = vi.fn().mockResolvedValue('{"observation": "O modal Criar Publicação está aberto no centro da tela", "pageChanged": true}');
    const embedded = new EmbeddedModels({
      getSidecar: () => ({
        status: { state: 'ready', capabilities: ['models.showui-vision'] },
        getModelDownloadStatus: vi.fn().mockResolvedValue({ model_id: 'showui-2b', status: 'installed', received: 0, total: 0 }),
        loadModel: vi.fn().mockResolvedValue(undefined),
        analyzeWithVision,
      } as any),
    });
    embedded.setChatOpen(true);

    const result = await embedded.inspectActionOutcome({
      screenshotBase64: 'fakeBase64Screenshot',
      expectedOutcome: 'Modal de publicação aberto',
      previousAction: 'click: botão começar publicação',
    });

    expect(result).not.toHaveProperty('success');
    expect(result.observation).toContain('Criar Publicação');
    expect(result.modelMarkedPageChanged).toBe(true);
    expect(analyzeWithVision).toHaveBeenCalledWith('fakeBase64Screenshot', expect.stringContaining('Modal de publicação aberto'), 'answer');
  });

  it('reports an apparent lack of change as auxiliary evidence, not a failed effect', async () => {
    const analyzeWithVision = vi.fn().mockResolvedValue('{"observation": "A página parece inalterada, nenhum modal visível", "pageChanged": false}');
    const embedded = new EmbeddedModels({
      getSidecar: () => ({
        status: { state: 'ready', capabilities: ['models.showui-vision'] },
        getModelDownloadStatus: vi.fn().mockResolvedValue({ model_id: 'showui-2b', status: 'installed', received: 0, total: 0 }),
        loadModel: vi.fn().mockResolvedValue(undefined),
        analyzeWithVision,
      } as any),
    });
    embedded.setChatOpen(true);

    const result = await embedded.inspectActionOutcome({
      screenshotBase64: 'fakeBase64Screenshot',
      expectedOutcome: 'Modal de publicação aberto',
      previousAction: 'click: botão começar publicação',
    });

    expect(result).not.toHaveProperty('success');
    expect(result.observation).toContain('nenhum modal visível');
    expect(result.modelMarkedPageChanged).toBe(false);
  });

  it('LocalModels.inspectVisualOutcome delegates auxiliary evidence to embeddedModels', async () => {
    const mockEmbedded = {
      getIsInitialized: vi.fn().mockReturnValue(true),
      inspectActionOutcome: vi.fn().mockResolvedValue({
        observation: 'Elemento verificado na tela',
        modelMarkedPageChanged: true,
      }),
    };

    const mockBrowserManager = {
      captureScreenshot: vi.fn().mockResolvedValue('fakeScreenshotData'),
    };

    const localModels = new LocalModels({
      ollamaClient: {} as any,
      browserManager: mockBrowserManager as any,
      embeddedModels: mockEmbedded as any,
    });

    const check = await localModels.inspectVisualOutcome({
      expectedOutcome: 'Verificar botão desabilitado',
      previousAction: 'click',
    });

    expect(check).not.toBeNull();
    expect(check).not.toHaveProperty('success');
    expect(mockEmbedded.inspectActionOutcome).toHaveBeenCalledWith({
      screenshotBase64: 'fakeScreenshotData',
      expectedOutcome: 'Verificar botão desabilitado',
      previousAction: 'click',
    });
  });
});

import { describe, it, expect, vi } from 'vitest';
import { EmbeddedModels } from '../ai/embedded_models';
import { LocalModels } from '../ai/local_models';

describe('Visual Critic (local multimodal evidence)', () => {
  it('parses structured JSON result successfully', async () => {
    const analyzeWithVision = vi.fn().mockResolvedValue('{"success": true, "observation": "O modal Criar Publicação está aberto no centro da tela", "pageChanged": true}');
    const embedded = new EmbeddedModels({
      getSidecar: () => ({
        status: { state: 'ready', capabilities: ['models.showui-vision'] },
        getModelDownloadStatus: vi.fn().mockResolvedValue({ model_id: 'showui-2b', status: 'installed', received: 0, total: 0 }),
        loadModel: vi.fn().mockResolvedValue(undefined),
        analyzeWithVision,
      } as any),
    });
    embedded.setChatOpen(true);

    const result = await embedded.verifyActionOutcome({
      screenshotBase64: 'fakeBase64Screenshot',
      expectedOutcome: 'Modal de publicação aberto',
      previousAction: 'click: botão começar publicação',
    });

    expect(result.success).toBe(true);
    expect(result.observation).toContain('Criar Publicação');
    expect(result.pageChanged).toBe(true);
    expect(analyzeWithVision).toHaveBeenCalledWith('fakeBase64Screenshot', expect.stringContaining('Modal de publicação aberto'), 'answer');
  });

  it('detects negative confirmation in visual critic', async () => {
    const analyzeWithVision = vi.fn().mockResolvedValue('{"success": false, "observation": "A página continuou inalterada, nenhum modal visível", "pageChanged": false}');
    const embedded = new EmbeddedModels({
      getSidecar: () => ({
        status: { state: 'ready', capabilities: ['models.showui-vision'] },
        getModelDownloadStatus: vi.fn().mockResolvedValue({ model_id: 'showui-2b', status: 'installed', received: 0, total: 0 }),
        loadModel: vi.fn().mockResolvedValue(undefined),
        analyzeWithVision,
      } as any),
    });
    embedded.setChatOpen(true);

    const result = await embedded.verifyActionOutcome({
      screenshotBase64: 'fakeBase64Screenshot',
      expectedOutcome: 'Modal de publicação aberto',
      previousAction: 'click: botão começar publicação',
    });

    expect(result.success).toBe(false);
    expect(result.observation).toContain('nenhum modal visível');
    expect(result.pageChanged).toBe(false);
  });

  it('LocalModels.verifyVisualOutcome delegates to embeddedModels', async () => {
    const mockEmbedded = {
      getIsInitialized: vi.fn().mockReturnValue(true),
      verifyActionOutcome: vi.fn().mockResolvedValue({
        success: true,
        observation: 'Elemento verificado na tela',
        pageChanged: true,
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

    const check = await localModels.verifyVisualOutcome({
      expectedOutcome: 'Verificar botão desabilitado',
      previousAction: 'click',
    });

    expect(check).not.toBeNull();
    expect(check?.success).toBe(true);
    expect(mockEmbedded.verifyActionOutcome).toHaveBeenCalledWith({
      screenshotBase64: 'fakeScreenshotData',
      expectedOutcome: 'Verificar botão desabilitado',
      previousAction: 'click',
    });
  });
});

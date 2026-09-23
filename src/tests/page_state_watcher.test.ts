import { describe, it, expect, vi } from 'vitest';
import { BrowserManager } from '../core/browser_manager';
import { runAssistantInteraction } from '../ai/assistant_response';

describe('Page State Watcher and Dynamic Course Correction', () => {
  it('detects modal divergence from DOM mutations in BrowserManager', async () => {
    const bm = new BrowserManager();
    const mockEvaluate = vi.fn()
      .mockResolvedValueOnce('https://example.com/feed') // evaluate window.location.href
      .mockResolvedValueOnce({
        diverged: true,
        reason: 'Novo elemento com role="dialog" detectado: "Criar uma publicação"',
        type: 'modal_appeared',
      });

    (bm as any).ensureConnection = vi.fn().mockResolvedValue({});
    (bm as any).evaluate = mockEvaluate;
    (bm as any).lastWatchedUrl = 'https://example.com/feed';

    const state = await bm.checkPageStateDivergence();
    expect(state.diverged).toBe(true);
    expect(state.reason).toContain('Criar uma publicação');
    expect(state.type).toBe('modal_appeared');
  });

  it('detects unexpected navigation divergence in BrowserManager', async () => {
    const bm = new BrowserManager();
    const mockEvaluate = vi.fn()
      .mockResolvedValueOnce('https://example.com/login'); // unexpected redirect

    (bm as any).ensureConnection = vi.fn().mockResolvedValue({});
    (bm as any).evaluate = mockEvaluate;
    (bm as any).lastWatchedUrl = 'https://example.com/feed';

    const state = await bm.checkPageStateDivergence();
    expect(state.diverged).toBe(true);
    expect(state.type).toBe('navigation_unexpected');
    expect(state.reason).toContain('Navegação de página não esperada');
  });

  it('halts command sequence and triggers dynamic course correction when page state diverges', async () => {
    const mockActionAgent = {
      execute: vi.fn().mockResolvedValue(undefined),
      interpret: vi.fn(),
    };

    let checkCount = 0;
    const mockBrowserManager = {
      evaluate: vi.fn().mockImplementation(async (expr: string) => {
        if (expr.includes('document.readyState')) return 'complete';
        if (expr.includes('window.location.href')) return 'https://example.com';
        return undefined;
      }),
      startPageStateWatcher: vi.fn().mockResolvedValue(true),
      checkPageStateDivergence: vi.fn().mockImplementation(async () => {
        checkCount += 1;
        // On the second command check, simulate a modal or error popup appearing
        if (checkCount >= 1) {
          return {
            diverged: true,
            reason: 'Novo elemento com role="dialog" detectado: "Aviso de Sessão"',
            type: 'modal_appeared',
          };
        }
        return { diverged: false };
      }),
      resetPageStateDivergence: vi.fn().mockResolvedValue(undefined),
      stopPageStateWatcher: vi.fn().mockResolvedValue(undefined),
    };

    const mockClient = {
      chat: vi.fn()
        // First round: model returns two commands
        .mockResolvedValueOnce({
          response: JSON.stringify({
            reply: 'Iniciando ação',
            plan: [{ id: '1', description: 'Passo 1' }],
            commands: [
              { type: 'click', data: { x: 100, y: 100 } },
              { type: 'click', data: { x: 200, y: 200 } },
            ],
          }),
        })
        // Second round (course correction retry): model replans and concludes
        .mockResolvedValueOnce({
          response: JSON.stringify({
            reply: 'Modal detectado, adaptando e finalizando plano',
            mode: 'verify_result',
            commands: [],
          }),
        }),
    };

    const result = await runAssistantInteraction({
      ollamaClient: mockClient as any,
      prompt: 'execute plano',
      model: 'test-model',
      deps: {
        actionAgent: mockActionAgent as any,
        browserManager: mockBrowserManager as any,
        log: vi.fn(),
        navigationTimeoutMs: 1,
        limits: { maxCommandsPerRound: 5 },
      },
    });

    // The second command was aborted because divergence occurred before command index 1
    expect(mockActionAgent.execute).toHaveBeenCalledTimes(1);
    expect(mockBrowserManager.checkPageStateDivergence).toHaveBeenCalled();
  });
});

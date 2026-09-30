import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AgenticCore } from '../core/agentic_core';
import { AccessibilityRanking } from '../ai/accessibility_ranking';

describe('AgenticCore E2E Pipeline', () => {
  let core: AgenticCore;

  beforeEach(() => {
    core = new AgenticCore({ sqlitePath: ':memory:' });
  });

  afterEach(() => {
    core.dispose();
  });

  it('runs complete pipeline from System-1 triage to AX Tree extraction, CDP Input, and SQLite persistence', async () => {
    // 1. Mock Laya System-1 DecisionGate
    const mockDecisionGate = {
      routeIntent: vi.fn().mockImplementation(async ({ message }) => {
        if (message.includes('olá') || message.includes('clima')) {
          return { route: 'chat', confidence: 0.98, applied: true };
        }
        return { route: 'automation', confidence: 0.95, applied: true };
      }),
    };
    core.gateway.setDecisionGate(mockDecisionGate as any);

    // 2. Mock Embedded Model Client no Gateway
    const mockModelClient = {
      chat: vi.fn().mockResolvedValue({ response: 'Hoje o dia está ensolarado.' }),
      generate: vi.fn().mockResolvedValue({ response: 'Texto de teste' }),
      listModels: vi.fn().mockResolvedValue(['qwen2.5:7b']),
    };
    core.gateway.registerProvider('embedded', mockModelClient);
    core.gateway.setActiveProvider('embedded');

    // 3. Teste do fluxo CHAT (não aciona automação nem toca no DOM)
    const chatResult = await core.processInstruction('olá, como está o clima?');
    expect(chatResult.route).toBe('chat');
    expect(chatResult.response).toBe('Hoje o dia está ensolarado.');
    expect(core.workingMemory.getStatus()).toBe('idle');
    expect(core.workingMemory.getTaskId()).toBeUndefined();

    // 4. Mock CDP Client para fluxo de AUTOMAÇÃO
    const mockCdpClient = {
      Accessibility: {
        enable: vi.fn().mockResolvedValue({}),
        getFullAXTree: vi.fn().mockResolvedValue({
          nodes: [
            {
              nodeId: 'root',
              role: { value: 'RootWebArea' },
              name: { value: 'Loja Virtual' },
              childIds: ['btn-comprar'],
            },
            {
              nodeId: 'btn-comprar',
              role: { value: 'button' },
              name: { value: 'Finalizar Compra' },
              backendDOMNodeId: 99,
            },
          ],
        }),
      },
      DOM: {
        enable: vi.fn().mockResolvedValue({}),
        getBoxModel: vi.fn().mockResolvedValue({
          model: {
            content: [150, 300, 300, 300, 300, 350, 150, 350], // center: (225, 325)
          },
        }),
      },
      Input: {
        dispatchMouseEvent: vi.fn().mockResolvedValue({}),
      },
    };

    // 5. Teste do fluxo AUTOMAÇÃO
    const autoResult = await core.processInstruction(
      'comprar o produto na loja',
      'tab-1',
      mockCdpClient,
    );

    expect(autoResult.route).toBe('automation');
    expect(autoResult.taskId).toBeDefined();
    expect(core.workingMemory.getStatus()).toBe('running');

    // 6. Validação de persistência na memória L2 (SQLite)
    const decisions = core.sessionMemory.getDecisions(autoResult.taskId!);
    expect(decisions).toHaveLength(1);
    expect(decisions[0].gate).toBe('intent-route');
    expect(decisions[0].decision).toBe('automation');

    // 7. Validação de PageContext por aba
    const pageCtx = core.pageContext.getContext('tab-1');
    expect(pageCtx).toBeDefined();
    expect(pageCtx?.actionableElements).toHaveLength(1);
    expect(pageCtx?.actionableElements[0].name).toBe('Finalizar Compra');

    // 8. Execução de clique semântico via CdpInputDispatcher
    const buttonNode = pageCtx!.actionableElements[0];
    const clickRes = await core.cdpInput.clickNode(mockCdpClient, buttonNode);
    expect(clickRes.clicked).toBe(true);
    expect(clickRes.x).toBe(225);
    expect(clickRes.y).toBe(325);
    expect(mockCdpClient.Input.dispatchMouseEvent).toHaveBeenCalledWith({
      type: 'mouseMoved',
      x: 225,
      y: 325,
    });

    // 9. Registro de checkpoint do passo na memória L2
    core.sessionMemory.saveCheckpoint(
      'sess-e2e',
      autoResult.taskId!,
      1,
      { action: 'clickNode', target: buttonNode.name, success: true },
    );
    const checkpoints = core.sessionMemory.getCheckpoints(autoResult.taskId!);
    expect(checkpoints).toHaveLength(1);
    expect(checkpoints[0].stepIndex).toBe(1);

    // 10. Snapshot do estado global do Core
    const snapshot = core.getSnapshot();
    expect(snapshot.activeTaskId).toBe(autoResult.taskId);
    expect(snapshot.taskStatus).toBe('running');
    expect(snapshot.openTabsCount).toBe(1);
  });

  it('keeps accessibility ranking independent of a Node native addon', () => {
    const ranking = new AccessibilityRanking();
    expect(ranking.normalizeAxNode('button', 'Confirmar')).toBe(true);
    expect(ranking.normalizeAxNode('generic', undefined)).toBe(false);
    expect(ranking.calculateSemanticRelevance('Comprar Agora', 'Comprar')).toBe(0.8);
    expect(ranking.calculateSemanticRelevance('Finalizar', 'Finalizar')).toBe(1.0);
    expect(ranking.calculateSemanticRelevance('Ajuda', 'Contato')).toBe(0.0);
  });
});

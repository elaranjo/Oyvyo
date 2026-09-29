/**
 * AgenticCore
 *
 * Módulo puro de domínio que centraliza a orquestração do agente no Oyvyo:
 * - Árvore de acessibilidade e despacho de eventos CDP
 * - Hierarquia de memória em 4 camadas (PageContext, L1, L2, L3)
 * - LLM Gateway unificado com triagem System-1 (Laya)
 * - Integração de alta performance via NativeCoreBridge
 *
 * Mantém a UI React desacoplada, atuando unicamente como view e emissora de comandos.
 */

import { AccessibilityTreeExtractor, type AXNodeSnapshot } from '../ai/accessibility_tree';
import { CdpInputDispatcher } from '../ai/cdp_input';
import {
  PageContextManager,
  WorkingMemoryL1,
  SessionMemoryL2,
  SemanticMemoryL3,
  type PageContext,
} from '../ai/memory';
import { LlmGateway, type IntentRouteResult } from '../ai/llm_gateway';
import { NativeCoreBridge } from './native_core_bridge';

export interface CoreStateSnapshot {
  activeTaskId?: string;
  taskStatus: string;
  activeProvider: string;
  openTabsCount: number;
  memoryL3Size: number;
  nativeBridgeActive: boolean;
}

export interface InstructionExecutionResult {
  route: 'chat' | 'automation';
  taskId?: string;
  response?: string;
  actionTaken?: string;
  success: boolean;
}

export class AgenticCore {
  public readonly pageContext: PageContextManager;
  public readonly workingMemory: WorkingMemoryL1;
  public readonly sessionMemory: SessionMemoryL2;
  public readonly semanticMemory: SemanticMemoryL3;
  public readonly gateway: LlmGateway;
  public readonly accessibility: AccessibilityTreeExtractor;
  public readonly cdpInput: CdpInputDispatcher;

  constructor(options: { sqlitePath?: string } = {}) {
    this.pageContext = new PageContextManager();
    this.workingMemory = new WorkingMemoryL1();
    this.sessionMemory = new SessionMemoryL2(options.sqlitePath ?? ':memory:');
    this.semanticMemory = new SemanticMemoryL3();
    this.gateway = new LlmGateway();
    this.accessibility = new AccessibilityTreeExtractor();
    this.cdpInput = new CdpInputDispatcher();
  }

  /**
   * Sincroniza o contexto da aba ativa extraindo a árvore de acessibilidade via CDP.
   */
  public async syncTabContext(
    tabId: string,
    url: string,
    title = '',
    cdpClient?: any,
  ): Promise<PageContext> {
    if (!cdpClient) {
      return this.pageContext.getOrCreateContext(tabId, url, title);
    }

    try {
      const tree = await this.accessibility.extractTree(cdpClient);
      const ctx = this.pageContext.syncFromAXTree(tabId, tree, url, title);

      // Salva sumário na camada L2
      this.sessionMemory.savePageSummary(
        url,
        title,
        `Página com ${ctx.actionableElements.length} elementos interativos e ${ctx.forms.length} formulários.`,
      );

      return ctx;
    } catch (err) {
      console.warn(`[AgenticCore] Falha ao extrair AX Tree para aba ${tabId}:`, err);
      return this.pageContext.getOrCreateContext(tabId, url, title);
    }
  }

  /**
   * Processa a instrução do usuário:
   * 1. Triagem rápida System-1 (Laya).
   * 2. Se for chat, responde diretamente sem tocar no DOM.
   * 3. Se for automação, inicia a tarefa na memória L1 e prepara o plano.
   */
  public async processInstruction(
    instruction: string,
    tabId?: string,
    cdpClient?: any,
  ): Promise<InstructionExecutionResult> {
    const triage: IntentRouteResult = await this.gateway.routeUserMessage(instruction, {
      executeDirectChatIfChat: true,
    });

    if (triage.route === 'chat') {
      return {
        route: 'chat',
        response: triage.directResponse ?? 'Comando processado via chat.',
        success: true,
      };
    }

    // Inicia nova tarefa na memória de trabalho L1
    const taskId = this.workingMemory.startTask(instruction);

    // Registra a decisão no SQLite (L2)
    this.sessionMemory.recordDecision(
      taskId,
      'intent-route',
      instruction,
      'automation',
      triage.confidence ?? 1.0,
      triage.system1Applied,
    );

    // Se tiver cliente CDP e aba, sincroniza árvore
    if (tabId && cdpClient) {
      await this.syncTabContext(tabId, 'active_tab', '', cdpClient);
    }

    this.workingMemory.addStep('init_automation', 'ready', `Iniciada tarefa ${taskId}`);

    return {
      route: 'automation',
      taskId,
      actionTaken: 'task_started',
      success: true,
    };
  }

  public onTabClosed(tabId: string): void {
    this.pageContext.onTabClosed(tabId);
  }

  public getSnapshot(): CoreStateSnapshot {
    return {
      activeTaskId: this.workingMemory.getTaskId(),
      taskStatus: this.workingMemory.getStatus(),
      activeProvider: this.gateway.getActiveProviderName(),
      openTabsCount: this.pageContext.size,
      memoryL3Size: this.semanticMemory.size,
      nativeBridgeActive: NativeCoreBridge.isNativeAvailable(),
    };
  }

  public dispose(): void {
    this.sessionMemory.close();
    this.pageContext.clear();
    this.workingMemory.clear();
    this.semanticMemory.clear();
  }
}

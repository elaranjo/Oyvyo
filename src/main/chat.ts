import { app } from 'electron';
import path from 'path';
import { runBrowserTask } from '../core/browser_task_runtime';
import type { AssistantExecutionDeps } from '../ai/assistant_response';
import { t } from '../i18n/i18n';
import { buildSystemPrompt, runAssistantInteraction } from '../ai/assistant_response';
import { settingsCache, getActiveModelClient } from './settings';
import {
  getActiveTab,
  getMainWindowRef,
  pushTabMessage,
  suspendInactiveTabs,
  updateOverlayState,
  type ChatMessage,
} from './tabs';
import type { AgentExtensions } from '../main';
import type { WebSocketBridge } from '../ai/websocket_bridge';
import { evaluatePermission, sharedPermissionManager } from '../agents/agent_permissions';
import { buildAgentContext } from '../agents/context_builder';
import { isProtectedAuthUrl } from '../security/protected_auth';
import { syncAgentChatOpenState } from './ipc';

export interface ChatRuntime {
  getExtensions: () => AgentExtensions | null;
  getBridge: () => WebSocketBridge | null;
  appendSessionLog: (entry: Record<string, unknown>) => void;
  lockWindow?: () => void;
  unlockWindow?: () => void;
}

let chatRuntime: ChatRuntime = {
  getExtensions: () => null,
  getBridge: () => null,
  appendSessionLog: () => {},
  lockWindow: () => {},
  unlockWindow: () => {},
};

export function registerChatRuntime(runtime: ChatRuntime): void {
  chatRuntime = runtime;
}

function getBridge(): WebSocketBridge | null {
  return chatRuntime.getBridge();
}

let messageCounter = 0;

let activeCancellation: { isCancelled: boolean } | null = null;
let activeAutomationManager: AgentExtensions['browserManager'] | null = null;

export function abortCurrentChat(): boolean {
  if (activeCancellation) {
    activeCancellation.isCancelled = true;
    sharedPermissionManager.cancelAll();
    void activeAutomationManager?.disconnect().catch((error: unknown) => {
      console.warn('[Chat] Failed to detach automation after cancellation:', error);
    });
    return true;
  }
  return false;
}

function createMessageId(role: ChatMessage['role']): string {
  const counter = messageCounter++;
  return `${role}-${Date.now()}-${counter}`;
}

export async function handleChatInput(text: string): Promise<{ success: boolean; error?: string }> {
  const extensions = chatRuntime.getExtensions();
  if (!extensions) {
    return { success: false, error: t('error.agents_not_initialised', undefined, settingsCache.language as any) };
  }

  if (extensions.isBusy) {
    return { success: false, error: t('error.agent_busy', undefined, settingsCache.language as any) };
  }

  // Notifica o backend imediatamente de que o chat está ativo, cancelando cooldown e mantendo os modelos carregados
  syncAgentChatOpenState(true, extensions);

  extensions.isBusy = true;
  chatRuntime.lockWindow?.();
  updateOverlayState(true);
  const cancellationToken = { isCancelled: false };
  activeCancellation = cancellationToken;
  let interactionSuccess = false;
  let automationManager: AgentExtensions['browserManager'] | null = null;
  try {
    const tab = getActiveTab();
    if (!tab) {
      return { success: false, error: t('error.no_active_tab', undefined, settingsCache.language as any) };
    }
    // Tab Sleeper: suspende abas inativas de segundo plano para economizar memória (8 GB RAM)
    suspendInactiveTabs(tab.id);
    if (isProtectedAuthUrl(tab.url)) {
      const error = 'A automação fica desativada em páginas de login, OAuth e SSO para proteger suas credenciais.';
      chatRuntime.appendSessionLog({ event: 'chat-blocked-protected-auth', tabId: tab.id });
      return { success: false, error };
    }

    const url = tab.url;
    const messageId = createMessageId('user');
    const userMessage: ChatMessage = {
      id: messageId,
      role: 'user',
      text,
    };

    tab.messages.push(userMessage);
    const mainWindow = getMainWindowRef();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('tab-messages-updated', {
        tabId: tab.id,
        messages: tab.messages,
      });
    }

    // Creating assistant message immediately for feedback
    const assistantMessage: ChatMessage = {
      id: createMessageId('assistant'),
      role: 'assistant',
      text: t('analyzing.page', undefined, settingsCache.language as any),
      thinking: undefined,
      plan: [],
      execution: [],
      success: undefined,
    };

    // Push the "Thinking..." message immediately
    pushTabMessage(tab.id, assistantMessage);

    // Falha depois do placeholder: substitui o "Analisando..." pelo erro e
    // avisa o painel de chat — sem isso a UI fica presa no loading.
    const failChat = (errorText: string): { success: boolean } => {
      assistantMessage.text = errorText;
      assistantMessage.success = false;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tab-messages-updated', {
          tabId: tab.id,
          messages: tab.messages,
        });
      }
      getBridge()?.broadcast({ type: 'chat', id: assistantMessage.id, text: errorText, success: false });
      chatRuntime.appendSessionLog({ event: 'chat-error', detail: errorText, tabId: tab.id });
      return { success: false };
    };

    // Garantir que o browserManager está conectado à aba ativa
    const manager = extensions?.browserManager ?? null;
    automationManager = manager;
    activeAutomationManager = manager;
    if (manager && typeof manager.attachToTab === 'function') {
      await manager.attachToTab(tab.id, { url: tab.url, title: tab.title }).catch((err) => {
        console.warn('[Chat] Failed to attach to active tab:', err);
      });
    }
    if (cancellationToken.isCancelled) {
      return failChat('Interação cancelada pelo usuário.');
    }

    const legacyRuntime = process.env.OYVYO_AGENT_RUNTIME_LEGACY === 'true';
    let prompt = text;
    if (legacyRuntime) {
    // Verificar se o usuário solicitou explicitamente análise visual/gráfico/imagem
    const userWantsVision = /\b(imagem|foto|gráfico|grafico|figura|canvas|desenho|print|printscreen|screenshot|leia a imagem)\b/i.test(text);

    let pageContext = `URL atual: ${url}\n`;

    // Rota Primária: DOM Scraping e Entendimento Semântico Ultra-rápido (~15ms)
    let pageUnderstanding = null;
    let markedElements: any[] = [];
    const vp = (extensions?.actionAgent as any)?.visualPerception ?? (extensions?.localModels as any)?.visualPerception;
    if (!userWantsVision && extensions.pageUnderstanding) {
      try {
        pageUnderstanding = await extensions.pageUnderstanding.capture();
        if (vp && typeof vp.markInteractiveElements === 'function') {
          markedElements = await vp.markInteractiveElements({ renderMarkers: false });
        }
      } catch (err) {
        console.warn('[Chat] Falha na extração de DOM semântico; caindo para percepção visual:', err);
      }
    }

    const hasRichDom = Boolean(
      pageUnderstanding && (
        (pageUnderstanding.fullText && pageUnderstanding.fullText.trim().length > 30) ||
        (Array.isArray(markedElements) && markedElements.length > 0)
      )
    );

    // Rota primária leve e veloz: DOM e controles interativos mapeados por coordenadas
    if (pageUnderstanding || (Array.isArray(markedElements) && markedElements.length > 0)) {
      if (pageUnderstanding && extensions.pageUnderstanding) {
        pageContext += `\n${extensions.pageUnderstanding.toContext(pageUnderstanding)}\n`;
      }
      if (Array.isArray(markedElements) && markedElements.length > 0) {
        pageContext += `\nCONTROLES INTERATIVOS IDENTIFICADOS NA PÁGINA (GROUNDING DIRETO):\nREGRA DE OURO PARA CLIQUES: Use SEMPRE {"type":"clickId","data":{"id":N}} com o ID abaixo para clicar no elemento com precisão:\n`;
        markedElements.forEach((el: any) => {
          const markerId = Number.isInteger(el.id) ? el.id : Number(el.text);
          const rawLabel = (el.text && String(el.text) !== String(markerId) ? el.text : '') || el.ariaLabel || el.placeholder || el.name || '';
          const label = rawLabel ? ` "${rawLabel.slice(0, 60)}"` : '';
          const coords = el.location ? ` em (x: ${Math.round(el.location.x + el.location.width / 2)}, y: ${Math.round(el.location.y + el.location.height / 2)})` : (el.center ? ` em (x: ${Math.round(el.center.x)}, y: ${Math.round(el.center.y)})` : '');
          const kind = el.editable ? 'campo editável' : (el.role === 'button' || el.type === 'button' || el.semanticHint === 'submit' ? 'botão' : (el.role === 'link' || el.type === 'a' ? 'link' : 'controle'));
          const state = [el.editable ? 'editável' : '', el.disabled ? 'desabilitado' : ''].filter(Boolean).join(', ');
          const stateStr = state ? ` [${state}]` : '';
          pageContext += `- [ID ${markerId}] ${kind}${label}${coords}${stateStr}\n`;
        });
      }
    } else if (userWantsVision && extensions.localModels) {
      // Rota Secundária: Visão Multimodal sob demanda (apenas se o usuário solicitou explicitamente análise de imagem)
      let pageAnalysis = null;
      try {
        if (mainWindow) {
          assistantMessage.text = t('analyzing.visual', undefined, settingsCache.language as any);
          mainWindow.webContents.send('tab-messages-updated', {
            tabId: tab.id,
            messages: tab.messages,
          });
        }
        pageAnalysis = await extensions.localModels.analyzePageContent();
        if (cancellationToken.isCancelled) {
          return failChat('Interação cancelada pelo usuário.');
        }
      } catch (error) {
        console.error('[Chat] Error analyzing visual page content:', error);
      }

      if (pageAnalysis && (pageAnalysis.description || (pageAnalysis.elements && pageAnalysis.elements.length > 0))) {
        const visualDescription = pageAnalysis.description
          .replace(/\b(?:marker|marcador)\s*#?\s*\[?\d+\]?/gi, 'controle visual identificado')
          .replace(/\b(?:clickId|visual\s*id)\s*[:=]?\s*\d+/gi, 'referência visual');
        pageContext += `\nBEGIN_VISUAL_PAGE_OBSERVATION\n${visualDescription}\nEND_VISUAL_PAGE_OBSERVATION\n`;
        pageContext += 'IMPORTANTE: Navegação visual via coordenadas (x, y) de cada controle.\n';

        if (pageAnalysis.elements && pageAnalysis.elements.length > 0) {
          pageContext += `\nCONTROLES VISUAIS IDENTIFICADOS NA TELA:\n`;
          pageAnalysis.elements.forEach((el: any) => {
            const markerId = Number.isInteger(el.id) ? el.id : Number(el.text);
            const rawLabel = (el.text && String(el.text) !== String(markerId) ? el.text : '') || el.ariaLabel || el.placeholder || el.name || '';
            const label = rawLabel ? ` "${rawLabel.slice(0, 60)}"` : '';
            const coords = el.location ? ` em (x: ${Math.round(el.location.x + el.location.width / 2)}, y: ${Math.round(el.location.y + el.location.height / 2)})` : '';
            const kind = el.editable ? 'campo editável' : (el.role === 'button' || el.type === 'button' || el.semanticHint === 'submit' ? 'botão' : (el.role === 'link' || el.type === 'a' ? 'link' : 'controle'));
            const state = [el.editable ? 'editável' : '', el.disabled ? 'desabilitado' : ''].filter(Boolean).join(', ');
            const stateStr = state ? ` [${state}]` : '';
            pageContext += `- [ID ${markerId}] ${kind}${label}${coords}${stateStr}\n`;
          });
        }
      }
    }

    // Build chat history for context
    const history = tab.messages
      .slice(-6) // Last 6 messages for context
      // Filter out the current "Thinking" message to avoid confusion in prompt
      .filter(msg => msg.id !== assistantMessage.id)
      .map((msg) => ({
        role: msg.role,
        content: msg.text,
      }));

    // Prepare prompt with system instructions and chat history
    const systemPrompt = buildSystemPrompt();
    prompt = buildAgentContext({
      system: systemPrompt,
      history,
      page: pageContext,
      maxChars: 480_000,
    }).text;

    }

    // Client do provider selecionado nas settings (ollama/anthropic/gemini/embedded)
    const modelClient = getActiveModelClient();
    if (legacyRuntime && !modelClient) {
      return failChat(
        t('error.provider_not_configured', { provider: settingsCache.provider }, settingsCache.language as any),
      );
    }
    if (legacyRuntime && !settingsCache.models.controller) {
      return failChat(
        t('error.model_not_selected', { provider: settingsCache.provider }, settingsCache.language as any),
      );
    }
    console.log(`[Chat] Usando provider "${settingsCache.provider}" para processamento`);
    if (legacyRuntime) console.warn('[Chat] Agent loop compatibility mode enabled');

    // Update status to "Planning"
    if (mainWindow) {
      assistantMessage.text = t('generating.plan', undefined, settingsCache.language as any);
      mainWindow.webContents.send('tab-messages-updated', {
        tabId: tab.id,
        messages: tab.messages,
      });
    }

    const executionDeps: AssistantExecutionDeps = {
        isCancelled: () => cancellationToken.isCancelled,
        actionAgent: extensions?.actionAgent ?? null,
        pageUnderstanding: extensions.pageUnderstanding,
        decisionGate: extensions.decisionGate,
        log: (entry) => chatRuntime.appendSessionLog(entry),
        progress: (event) => {
          getBridge()?.broadcast({ type: 'status', progress: event });
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('agent-status', { progress: event, busy: true });
          }
        },
        authorizeCommand: async (command, context) => {
          const policy = evaluatePermission(command, [], context);
          if (policy.decision === 'deny') return { allowed: false, reason: policy.reason };
          if (policy.decision === 'allow') return { allowed: true, reason: policy.reason };
          const approved = await sharedPermissionManager.request(command, context);
          return { allowed: approved, reason: approved ? undefined : 'Ação rejeitada ou confirmação expirada.' };
        },
        browserManager: manager
          ? {
            evaluate: (expression: string) => manager.evaluate(expression),
            waitForStability: () => manager.waitForStability(),
            captureScreenshot: () => manager.captureScreenshot(),
            startPageStateWatcher: () => manager.startPageStateWatcher(),
            checkPageStateDivergence: () => manager.checkPageStateDivergence(),
            resetPageStateDivergence: () => manager.resetPageStateDivergence(),
            stopPageStateWatcher: () => manager.stopPageStateWatcher(),
            setExpectedNavigation: (url?: string) => manager.setExpectedNavigation(url),
          }
          : undefined,
      };
    let interaction;
    if (legacyRuntime) {
      interaction = await runAssistantInteraction({ ollamaClient: modelClient!, providerName: settingsCache.provider,
        prompt, model: settingsCache.models.controller, localModels: extensions.localModels, deps: executionDeps });
    } else {
      const embedded = extensions.embeddedModels;
      embedded.pinActiveTask();
      try {
        if (!await embedded.ensureReady()) return failChat('O modelo local Qwen2.5 0.5B não está pronto. Verifique o download no painel de modelos.');
        interaction = await runBrowserTask({ instruction: text, reasoning: embedded, vision: embedded,
          planner: settingsCache.provider === 'embedded' ? undefined : modelClient ?? undefined,
          plannerModel: settingsCache.models.controller, deps: executionDeps,
          memoryPath: path.join(app.getPath('userData'), 'agent-sessions.sqlite'),
        });
      } finally { embedded.unpinActiveTask(); }
    }
    interactionSuccess = interaction.success;

    // Exibir plano de ação no console para debug
    if (interaction.parsed?.plan && interaction.parsed.plan.length > 0) {
      console.log('[Chat] Plano de ação:', JSON.stringify(interaction.parsed.plan, null, 2));
      console.log('[Chat] Modo de execução:', interaction.parsed.mode);
      console.log('[Chat] Passo atual:', interaction.parsed.currentStep);
    }

    const displayText = interaction.reply;
    const commands = interaction.parsed?.commands ?? [];
    const plan = interaction.parsed?.plan ?? [];
    const currentStep = interaction.parsed?.currentStep ?? 0;
    const planMode = interaction.parsed?.mode || 'analyze';
    const execution = interaction.execution;
    const thinkingDetails = JSON.stringify(
      {
        plan,
        commands,
        execution,
        success: interaction.success,
        mode: interaction.mode,
      },
      null,
      2,
    );

    // UPDATE the existing message object IN PLACE
    assistantMessage.text = displayText;
    assistantMessage.thinking = thinkingDetails;
    assistantMessage.plan = plan;
    assistantMessage.currentStep = currentStep;
    assistantMessage.mode = planMode;
    assistantMessage.execution = execution;
    assistantMessage.success = interaction.success;

    // Notify UI of the final update
    if (mainWindow) {
      mainWindow.webContents.send('tab-messages-updated', {
        tabId: tab.id,
        messages: tab.messages,
      });
    }

    // pushTabMessage was already called at start, so no need to call it again.
    // The object reference in 'tab.messages' is already updated.

    chatRuntime.appendSessionLog({
      event: 'chat',
      role: 'assistant',
      text: assistantMessage.text,
      tabId: tab.id,
    });
    getBridge()?.broadcast({
      type: 'chat',
      id: assistantMessage.id,
      text: assistantMessage.text,
      thinking: assistantMessage.thinking,
      plan,
      currentStep,
      mode: planMode,
      execution,
      success: interaction.success,
    });
    if (interaction.mode === 'aborted') {
      chatRuntime.appendSessionLog({ event: 'chat-aborted', raw: interaction.raw, tabId: tab.id });
    }
  } catch (error) {
    const messageText =
      error instanceof Error
        ? `[Assistant Error] ${error.message}`
        : `[Assistant Error] ${String(error)}`;
    const assistantMessage: ChatMessage = {
      id: createMessageId('assistant'),
      role: 'assistant',
      text: messageText,
    };

    // Obter a tab novamente para garantir que ainda é válida
    const currentTab = getActiveTab();
    if (currentTab) {
      pushTabMessage(currentTab.id, assistantMessage);
      chatRuntime.appendSessionLog({
        event: 'chat-error',
        detail: messageText,
        tabId: currentTab.id,
      });
    } else {
      chatRuntime.appendSessionLog({
        event: 'chat-error',
        detail: messageText,
        tabId: 'unknown',
      });
    }

    getBridge()?.broadcast({ type: 'chat', text: messageText });
  } finally {
    activeCancellation = null;
    if (extensions) {
      extensions.isBusy = false;
      updateOverlayState(false);
      getBridge()?.sendStatus({
        mode: extensions.aiControl.getMode() as 'AI' | 'USER',
        lastAction: 'idle',
        busy: false,
      });
      try {
        if (automationManager && !cancellationToken.isCancelled) {
          await extensions.actionAgent?.visualPerception?.unmarkElements();
        }
        await extensions.actionAgent?.scheduleCursorDismissal(5000);
      } catch (error) {
        console.error('[Chat] Failed to clear visual marks:', error);
      }
    }
    if (automationManager) {
      await automationManager.disconnect().catch((error: unknown) => {
        console.warn('[Chat] Failed to detach automation after interaction:', error);
      });
    }
    activeAutomationManager = null;
    const mainWindow = getMainWindowRef();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('agent-status', { busy: false, lastAction: 'idle' });
    }
    chatRuntime.unlockWindow?.();
  }

  return { success: interactionSuccess };
}

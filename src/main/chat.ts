import { runBrowserTask } from '../core/browser_task_runtime';
import type { AssistantExecutionDeps } from '../ai/assistant_response';
import { t } from '../i18n/i18n';
import { settingsCache } from './settings';
import type { RustSidecarClient } from '../core/rust_sidecar_client';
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
import { isProtectedAuthUrl } from '../security/protected_auth';
import { syncAgentChatOpenState } from './ipc';
import { windowContextRegistry } from '../profiles/window_context_registry';

export interface ChatRuntime {
  getExtensions: () => AgentExtensions | null;
  getBridge: () => WebSocketBridge | null;
  appendSessionLog: (entry: Record<string, unknown>) => void;
  getSidecar?: () => RustSidecarClient | null;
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
    const profileContext = windowContextRegistry.getContextForSender(tab.view.webContents);
    // Tab Sleeper: suspende abas inativas de segundo plano para economizar memória (8 GB RAM)
    suspendInactiveTabs(tab.id);
    if (isProtectedAuthUrl(tab.url)) {
      const error = 'A automação fica desativada em páginas de login, OAuth e SSO para proteger suas credenciais.';
      chatRuntime.appendSessionLog({ event: 'chat-blocked-protected-auth', tabId: tab.id });
      return { success: false, error };
    }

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

    // Let the Rust core handle the cheap intent route before touching the page.
    // If it is still starting or unavailable, the browser path remains usable.
    const sidecar = chatRuntime.getSidecar?.();
    if (sidecar?.status.state === 'ready' && sidecar.status.capabilities.includes('agent.intent-routing')) {
      try {
        const route = await sidecar.classifyInstruction(text, settingsCache.provider !== 'embedded');
        chatRuntime.appendSessionLog({ event: 'sidecar-intent-route', route, tabId: tab.id });
        if (route === 'direct_chat') {
          const modelClient = settingsCache.provider === 'embedded' ? extensions.embeddedModels : null;
          const history = tab.messages
            .filter((message) => message.id !== assistantMessage.id)
            .slice(-12)
            .map((message) => ({ role: message.role, content: message.text }));
          const embedded = settingsCache.provider === 'embedded' ? extensions.embeddedModels : null;
          embedded?.pinActiveTask();
          let result;
          let fallbackNotice = '';
          try {
            if (embedded && !await embedded.ensureReady()) return failChat('O modelo local Qwen2.5 0.5B não está pronto. Verifique o download no painel de modelos.');
            if (settingsCache.provider === 'embedded' && modelClient) result = await modelClient.chat({
              messages: [
                { role: 'system', content: 'You are Oyvyo, a helpful browser assistant. Answer conversational requests directly and do not claim to have changed the current page.' },
                ...history,
              ],
              model: settingsCache.models.controller,
            });
            else result = { response: await sidecar.planWithProvider(settingsCache.provider as 'ollama' | 'anthropic' | 'gemini', settingsCache.models.controller, [
              { role: 'system', content: 'You are Oyvyo, a helpful browser assistant. Answer conversational requests directly and do not claim to have changed the current page.' },
              ...history,
            ], { endpoint: settingsCache.provider === 'ollama' ? settingsCache.ollamaUrl : undefined }) };
          } catch (error) {
            if (embedded) return failChat(error instanceof Error ? error.message : String(error));
            const localReasoning = extensions.embeddedModels;
            localReasoning.pinActiveTask();
            try {
              if (!await localReasoning.ensureReady()) throw new Error('O modelo local Qwen2.5 0.5B não está pronto.');
              result = await localReasoning.chat({
                messages: [
                  { role: 'system', content: 'You are Oyvyo, a helpful browser assistant. Answer conversational requests directly and do not claim to have changed the current page.' },
                  ...history,
                ],
                model: 'qwen2.5-0.5b',
              });
              fallbackNotice = `O provider ${settingsCache.provider} está indisponível; respondi com o Qwen local.\n\n`;
              chatRuntime.appendSessionLog({ event: 'provider-fallback-local', provider: settingsCache.provider, model: 'qwen2.5-0.5b', tabId: tab.id });
            } catch (fallbackError) {
              return failChat(fallbackError instanceof Error ? fallbackError.message : 'O provider e o modelo local estão indisponíveis.');
            } finally {
              localReasoning.unpinActiveTask();
            }
          } finally {
            embedded?.unpinActiveTask();
          }
          assistantMessage.text = `${fallbackNotice}${result.response}`;
          assistantMessage.success = true;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('tab-messages-updated', { tabId: tab.id, messages: tab.messages });
          }
          getBridge()?.broadcast({ type: 'chat', id: assistantMessage.id, text: assistantMessage.text, success: true });
          chatRuntime.appendSessionLog({ event: 'chat', role: 'assistant', text: assistantMessage.text, tabId: tab.id });
          return { success: true };
        }
      } catch (error) {
        // The sidecar is advisory for this fast route. A failed/late request
        // must not prevent the existing browser automation path from running.
        console.warn('[Chat] Rust intent route unavailable; continuing with page interaction:', error);
      }
    }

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

    console.log(`[Chat] Usando provider "${settingsCache.provider}" para processamento`);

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
        requestApproval: async (command, context, metadata) => {
          const approved = await sharedPermissionManager.request(command, context, metadata);
          return { approved, reason: approved ? undefined : 'Ação rejeitada ou confirmação expirada.' };
        },
        browserManager: manager
          ? {
            evaluate: (expression: string) => manager.evaluate(expression),
            getCurrentTabId: () => manager.getCurrentTabId(),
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
    const embedded = extensions.embeddedModels;
    embedded.pinActiveTask();
    let interaction;
    try {
      if (settingsCache.provider === 'embedded' && !await embedded.ensureReady()) {
        return failChat('O modelo local Qwen2.5 0.5B não está pronto. Verifique o download no painel de modelos.');
      }
      if (!profileContext) return failChat('Não foi possível identificar o perfil desta aba com segurança.');
      interaction = await runBrowserTask({ instruction: text, reasoning: embedded, vision: embedded,
        browserScope: { profileId: profileContext.id, tabId: tab.id },
        planner: settingsCache.provider === 'embedded' ? undefined : {
          provider: settingsCache.provider as 'ollama' | 'anthropic' | 'gemini',
          endpoint: settingsCache.provider === 'ollama' ? settingsCache.ollamaUrl : undefined,
        },
        plannerModel: settingsCache.models.controller,
        actionPlannerModel: settingsCache.models.action,
        deps: executionDeps,
        sidecar: chatRuntime.getSidecar?.() ?? undefined,
      });
    } finally { embedded.unpinActiveTask(); }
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
      chatRuntime.appendSessionLog({ event: 'chat-aborted', tabId: tab.id, outcome: 'aborted' });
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

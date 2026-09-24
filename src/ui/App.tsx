import React, { useCallback, useEffect, useRef, useState } from 'react';
import ChatPanel, { ChatMessage } from './ChatPanel';
import SettingsPanel, { SettingsState } from './SettingsPanel';
import NativeBrowserView from './NativeBrowserView';
import Icon from './Icon';
import './styles.css';
import { getDefaultLocale, I18nProvider, translateForLocale, type Locale } from './i18n';
import { SitePermissionsPrompt, type SitePermissionPromptData } from './SitePermissionsPrompt';
import { PrivacyManagerPanel } from './PrivacyManagerPanel';
import { HistoryPanel } from './HistoryPanel';
import { DownloadsPanel } from './DownloadsPanel';


const SETTINGS_KEY = 'abytu-browser-settings';
const DEFAULT_WS_URL = 'ws://127.0.0.1:9424';

function formatAgentProgress(progress: { type?: string; phase?: string; command?: { type?: string }; result?: string }): string {
  if (progress.type === 'phase') return progress.phase ?? 'phase';
  if (progress.type === 'commandStart') return `command:${progress.command?.type ?? 'unknown'}`;
  if (progress.type === 'commandEnd') return `result:${progress.result ?? 'unknown'}`;
  if (progress.type === 'retry') return 'retry';
  if (progress.type === 'compacted') return 'context-compacted';
  if (progress.type === 'complete') return 'complete';
  return progress.type ?? 'agent-progress';
}

const DEFAULT_SETTINGS: SettingsState = {
  provider: 'ollama',
  ollamaUrl: 'http://localhost:11434',
  models: {
    controller: 'llama3.2',
    perception: 'llama3.2',
    action: 'llama3.2',
    planning: 'llama3.2',
  },
  simulateHuman: true,
  aiControlEnabled: false,
  apiKey: undefined,
  anthropicApiKey: undefined,
  geminiApiKey: undefined,
  aiControlConsentAt: undefined,
  language: getDefaultLocale(),
};

const loadSettings = (): SettingsState => {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      return DEFAULT_SETTINGS;
    }
    const parsed = JSON.parse(raw) as SettingsState;
    return { ...DEFAULT_SETTINGS, ...parsed, language: parsed.language ?? DEFAULT_SETTINGS.language };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

const normalizeChatMessage = (message: any): ChatMessage => {
  const baseId = typeof message?.id === 'string' ? message.id : `msg-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const role = message?.role === 'assistant' ? 'assistant' : 'user';
  const content = typeof message?.content === 'string' ? message.content : typeof message?.text === 'string' ? message.text : '';
  const plan = Array.isArray(message?.plan) ? message.plan : [];
  const currentStep = typeof message?.currentStep === 'number' ? message.currentStep : undefined;
  const mode = typeof message?.mode === 'string' ? message.mode : undefined;
  return {
    id: baseId,
    role,
    content,
    thinking: typeof message?.thinking === 'string' ? message.thinking : undefined,
    plan,
    currentStep,
    mode,
  };
};

export const App: React.FC = () => {
  const [settings, setSettings] = useState<SettingsState>(() => loadSettings());
  const socketRef = useRef<WebSocket | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<
    'connecting' | 'open' | 'closed' | 'error'
  >('connecting');
  const [agentBusy, setAgentBusy] = useState(false);
  const [lastAgentAction, setLastAgentAction] = useState<string | null>(null);
  const [cdpConnected, setCdpConnected] = useState<boolean | null>(null);
  const [lastThinking, setLastThinking] = useState<string | null>(null);
  const [isThinkingOpen, setIsThinkingOpen] = useState(false);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [panelView, setPanelView] = useState<'chat' | 'settings'>('chat');
  const [panelWidth, setPanelWidth] = useState(400); // Default 400px
  const [isResizing, setIsResizing] = useState(false);
  const [permissionRequest, setPermissionRequest] = useState<{ id: string; description: string; risk: string } | null>(null);
  const [sitePermissionPrompt, setSitePermissionPrompt] = useState<SitePermissionPromptData | null>(null);
  const [isPrivacyManagerOpen, setIsPrivacyManagerOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isDownloadsOpen, setIsDownloadsOpen] = useState(false);
  const [recoverableCrash, setRecoverableCrash] = useState<{ hasCrash: boolean; tabCount?: number } | null>(null);
  const isSettingsLoadedRef = useRef(false);
  const prevProviderRef = useRef<string>(settings.provider);

  const handleResolveSitePermission = async (requestId: string, decision: 'allow-once' | 'allow-always' | 'deny') => {
    if (window.electronBrowser?.resolveSitePermissionPrompt) {
      await window.electronBrowser.resolveSitePermissionPrompt(requestId, decision);
    }
    setSitePermissionPrompt(null);
  };

  const handleRestoreCrash = async () => {
    if (window.electronBrowser?.restoreCrashSession) {
      await window.electronBrowser.restoreCrashSession();
    }
    setRecoverableCrash(null);
  };

  const handleDiscardCrash = async () => {
    if (window.electronBrowser?.discardCrashSession) {
      await window.electronBrowser.discardCrashSession();
    }
    setRecoverableCrash(null);
  };

  useEffect(() => {
    const handleOpenPrivacy = () => setIsPrivacyManagerOpen(true);
    const handleOpenHistory = () => setIsHistoryOpen(true);
    const handleOpenDownloads = () => setIsDownloadsOpen(true);
    window.addEventListener('openPrivacyManager', handleOpenPrivacy);
    window.addEventListener('openHistory', handleOpenHistory);
    window.addEventListener('openDownloads', handleOpenDownloads);

    // Check for crash recovery on boot
    if (window.electronBrowser?.getRecoverableSession) {
      window.electronBrowser.getRecoverableSession().then((res) => {
        if (res?.success && res.hasCrash) {
          let count = 0;
          if (res.snapshot?.windows) {
            for (const win of res.snapshot.windows) {
              count += (win.tabs?.length || 0);
            }
          }
          setRecoverableCrash({ hasCrash: true, tabCount: count });
        }
      }).catch(() => undefined);
    }

    return () => {
      window.removeEventListener('openPrivacyManager', handleOpenPrivacy);
      window.removeEventListener('openHistory', handleOpenHistory);
      window.removeEventListener('openDownloads', handleOpenDownloads);
    };
  }, []);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('privacy-manager', isPrivacyManagerOpen);
    }
  }, [isPrivacyManagerOpen]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('history-modal', isHistoryOpen);
    }
  }, [isHistoryOpen]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('downloads-modal', isDownloadsOpen);
    }
  }, [isDownloadsOpen]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('site-permission-prompt', Boolean(sitePermissionPrompt));
    }
  }, [sitePermissionPrompt]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('permission-request', Boolean(permissionRequest));
    }
  }, [permissionRequest]);


  useEffect(() => {
    if (window.electronBrowser?.getSettings) {
      window.electronBrowser
        .getSettings()
        .then((res: any) => {
          if (res?.success && res?.settings) {
            setSettings((prev) => ({
              ...prev,
              ...res.settings,
            }));
            prevProviderRef.current = res.settings.provider;
          }
          isSettingsLoadedRef.current = true;
        })
        .catch((err: any) => {
          console.warn('[UI] Falha ao carregar configurações do backend:', err);
          isSettingsLoadedRef.current = true;
        });
    } else {
      isSettingsLoadedRef.current = true;
    }
  }, []);

  useEffect(() => {
    // Chaves de API nunca vão pro localStorage (texto plano); o main process
    // persiste criptografadas via safeStorage.
    const { apiKey, anthropicApiKey, geminiApiKey, ...persistable } = settings;
    void apiKey;
    void anthropicApiKey;
    void geminiApiKey;
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(persistable));
  }, [settings]);

  useEffect(() => {
    // Se estiver no Electron com IPC disponível, priorizar IPC nativo
    if (window.electronBrowser) {
      setConnectionStatus('open');
      const queryCdp = () => {
        if (window.electronBrowser?.checkCDP) {
          window.electronBrowser.checkCDP().then((res) => {
            if (typeof res?.connected === 'boolean') {
              setCdpConnected(res.connected);
            }
          }).catch(() => undefined);
        }
      };

      queryCdp();
      // Retry a couple of times during startup bootstrapping
      const t1 = setTimeout(queryCdp, 500);
      const t2 = setTimeout(queryCdp, 1500);

      if (window.electronBrowser.getAgentStatus) {
        window.electronBrowser.getAgentStatus().then((st) => {
          if (typeof st?.busy === 'boolean') setAgentBusy(st.busy);
        }).catch(() => undefined);
      }
      const cleanupStatus = window.electronBrowser.onAgentStatus?.((payload) => {
        if (typeof payload.busy === 'boolean') {
          setAgentBusy(payload.busy);
        }
        if (typeof payload.lastAction === 'string') {
          setLastAgentAction(payload.lastAction);
        }
        if (payload.progress) setLastAgentAction(formatAgentProgress(payload.progress));
      });
      const cleanupCdpStatus = window.electronBrowser.onCdpStatus?.((payload) => {
        if (typeof payload.connected === 'boolean') {
          setCdpConnected(payload.connected);
        }
      });
      const cleanupPermission = window.electronBrowser.onPermissionRequest?.((request) => {
        if (request?.id && request?.description && request?.risk) setPermissionRequest(request);
      });
      const cleanupSitePrompt = window.electronBrowser.onSitePermissionPrompt?.((prompt) => {
        if (prompt?.requestId && prompt?.origin && prompt?.capability) {
          setSitePermissionPrompt(prompt);
        }
      });
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
        cleanupStatus?.();
        cleanupCdpStatus?.();
        cleanupPermission?.();
        cleanupSitePrompt?.();
      };
    }

    // In Electron environment, WebSocket connection is not used
    if (window.electronBrowser) {
      return;
    }

    let reconnectDelay = 1000;
    let reconnectTimer: number | undefined;
    let shouldReconnect = true;

    const connect = () => {
      setConnectionStatus('connecting');
      const ws = new WebSocket(DEFAULT_WS_URL);
      socketRef.current = ws;

      ws.onopen = () => {
        reconnectDelay = 1000;
        setConnectionStatus('open');
        ws.send(JSON.stringify({ type: 'action', command: { type: 'checkCDP' } }));
      };
      ws.onclose = () => {
        setConnectionStatus('closed');
        if (!shouldReconnect) {
          return;
        }
        reconnectTimer = window.setTimeout(() => {
          reconnectDelay = Math.min(reconnectDelay * 1.5, 10_000);
          connect();
        }, reconnectDelay);
      };
      ws.onerror = () => {
        setConnectionStatus('error');
        ws.close();
      };
      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data?.toString() ?? '{}');
          if (payload.type === 'status') {
            if (typeof payload.lastAction === 'string') {
              setLastAgentAction(payload.lastAction);
            }
            if (typeof payload.busy === 'boolean') {
              setAgentBusy(payload.busy);
            }
            if (payload.progress) setLastAgentAction(formatAgentProgress(payload.progress));
          } else if (payload.type === 'cdpStatus' && typeof payload.connected === 'boolean') {
            setCdpConnected(payload.connected);
          } else if (payload.type === 'chat' && typeof payload.text === 'string') {
            const normalized = normalizeChatMessage({
              id: typeof payload.id === 'string' ? payload.id : `assistant-${Date.now()}`,
              role: 'assistant',
              content: payload.text,
              plan: payload.plan,
              currentStep: payload.currentStep,
              mode: payload.mode,
              thinking: payload.thinking,
            });
            if (typeof payload.thinking === 'string') {
              setLastThinking(payload.thinking);
              setIsThinkingOpen(false);
            }

            setMessages((prev) => {
              const existingIndex = prev.findIndex((m) => m.id === normalized.id);
              if (existingIndex !== -1) {
                // Update existing message
                const newMessages = [...prev];
                newMessages[existingIndex] = { ...newMessages[existingIndex], ...normalized };
                return newMessages;
              }
              // Append new message
              return [...prev, normalized];
            });
          }
        } catch (error) {
          // eslint-disable-next-line no-console
          console.warn('[UI] Failed to parse socket payload', error);
        }
      };
    };

    connect();

    return () => {
      shouldReconnect = false;
      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
      }
      if (socketRef.current) {
        socketRef.current.close();
      }
    };
  }, []);

  // Listen for tab updates to track active tab
  useEffect(() => {
    if (!window.electronBrowser) return;

    // Get initial tab state
    window.electronBrowser.getTabList().then(({ activeTabId: initialActiveTabId }) => {
      if (initialActiveTabId) {
        setActiveTabId(initialActiveTabId);
      }
    });

    const cleanupTabsUpdated = window.electronBrowser.onTabsUpdated(({ activeTabId: newActiveTabId }) => {
      setActiveTabId(newActiveTabId);
    });

    // Listen for tab message updates
    const cleanupMessagesUpdated = window.electronBrowser.onTabMessagesUpdated(({ tabId, messages: updatedMessages }) => {
      if (tabId === activeTabId) {
        const normalized = Array.isArray(updatedMessages) ? updatedMessages.map(normalizeChatMessage) : [];
        setMessages(normalized);
      }
    });

    return () => {
      cleanupTabsUpdated();
      cleanupMessagesUpdated();
    };
  }, [activeTabId]);

  const sendPayload = useCallback((payload: unknown) => {
    if (!socketRef.current || socketRef.current.readyState !== WebSocket.OPEN) {
      return;
    }
    socketRef.current.send(JSON.stringify(payload));
  }, []);

  const handleSendMessage = async (text: string) => {
    if (!activeTabId) {
      return;
    }

    // Adicionar mensagem do usuário imediatamente
    setMessages((prev) => [
      ...prev,
      {
        id: `user-${Date.now()}`,
        role: 'user',
        content: text,
      },
    ]);

    // Optimistically set busy state to lock UI immediately
    setAgentBusy(true);
    window.electronBrowser?.setChatOpen?.(true).catch(() => {});

    if (window.electronBrowser?.sendChat) {
      try {
        const res = await window.electronBrowser.sendChat(text);
        if (res && !res.success && res.error) {
          setMessages((prev) => [
            ...prev,
            {
              id: `system-${Date.now()}`,
              role: 'assistant',
              content: res.error ?? 'Erro ao processar mensagem.',
            },
          ]);
          setAgentBusy(false);
        }
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `system-${Date.now()}`,
            role: 'assistant',
            content: `Erro ao enviar mensagem via IPC: ${String(err)}`,
          },
        ]);
        setAgentBusy(false);
      }
      return;
    }

    if (!socketRef.current || socketRef.current.readyState !== WebSocket.OPEN) {
      setMessages((prev) => [
        ...prev,
        {
          id: `system-${Date.now()}`,
          role: 'assistant',
          content: translateForLocale(settings.language, 'chat.websocketUnavailable'),
        },
      ]);
      setAgentBusy(false); // Revert if failed
      return;
    }
    sendPayload({ type: 'chat', text });
  };

  const handleToggleAiControl = (enabled: boolean) => {
    const next = { ...settings, aiControlEnabled: enabled };
    setSettings(next);
    if (window.electronBrowser?.updateSettings) {
      window.electronBrowser.updateSettings(next).catch(() => {});
    } else {
      sendPayload({
        type: 'action',
        command: {
          type: 'toggleMode',
          data: { mode: enabled ? 'AI' : 'USER' },
        },
      });
      sendPayload({ type: 'settings', data: next });
    }
  };

  const handleToggleSimulateHuman = (enabled: boolean) => {
    const next = { ...settings, simulateHuman: enabled };
    setSettings(next);
    if (window.electronBrowser?.updateSettings) {
      window.electronBrowser.updateSettings(next).catch(() => {});
    } else {
      sendPayload({
        type: 'settings',
        data: next,
      });
    }
  };

  const handleToggleEmbeddedModels = (enabled: boolean) => {
    const next = { ...settings, useEmbeddedModels: enabled };
    setSettings(next);
    if (window.electronBrowser?.updateSettings) {
      window.electronBrowser.updateSettings(next).catch(() => {});
    } else {
      sendPayload({
        type: 'settings',
        data: next,
      });
    }
  };

  const handleNavigate = (url: string) => {
    if (window.electronBrowser?.navigate) {
      window.electronBrowser.navigate(url).catch(() => {});
    } else {
      sendPayload({
        type: 'action',
        command: {
          type: 'navigate',
          data: { url },
        },
      });
    }
  };

  const handleAbortAgent = useCallback(async () => {
    if (window.electronBrowser?.abortAgent) {
      await window.electronBrowser.abortAgent();
    }
  }, []);

  useEffect(() => {
    if (!isSettingsLoadedRef.current) {
      return;
    }

    const syncSettings = () => {
      if (window.electronBrowser?.updateSettings) {
        window.electronBrowser.updateSettings(settings).catch((err: any) => {
          console.error('[UI] Falha ao sincronizar configurações via IPC:', err);
        });
      } else if (connectionStatus === 'open') {
        sendPayload({ type: 'settings', data: settings });
      }
    };

    // Se o provider mudou, sincronizar imediatamente; caso contrário debounce para digitação
    if (settings.provider !== prevProviderRef.current) {
      prevProviderRef.current = settings.provider;
      syncSettings();
      return;
    }

    const timer = setTimeout(syncSettings, 250);
    return () => clearTimeout(timer);
  }, [connectionStatus, sendPayload, settings]);

  const syncLayout = useCallback(
    (open: boolean) => {
      if (window.electronBrowser) {
        window.electronBrowser.updateLayout(open ? panelWidth : 0);
      }
    },
    [panelWidth],
  );

  const togglePanel = useCallback(() => {
    if (agentBusy) return; // Locked when busy
    const newOpen = !isPanelOpen;
    setIsPanelOpen(newOpen);
    syncLayout(newOpen);
  }, [isPanelOpen, syncLayout, agentBusy]);

  const openChat = useCallback(() => {
    setIsPanelOpen(true);
    setPanelView('chat');
    syncLayout(true);
    window.electronBrowser?.setChatOpen?.(true).catch(() => {});
  }, [syncLayout]);

  const openSettings = useCallback(() => {
    setIsPanelOpen(true);
    setPanelView('settings');
    syncLayout(true);
  }, [syncLayout]);

  // Listen for panel open events from browser toolbar
  useEffect(() => {
    const handleOpenPanel = (event: CustomEvent) => {
      if (event.detail === 'chat') {
        openChat();
      } else if (event.detail === 'settings') {
        openSettings();
      }
    };

    window.addEventListener('openAIPanel', handleOpenPanel as EventListener);
    return () => {
      window.removeEventListener('openAIPanel', handleOpenPanel as EventListener);
    };
  }, [openChat, openSettings]);

  // Sincronizar estado de abertura do chat com o backend para aquecimento/cooldown dos modelos
  useEffect(() => {
    const isChatOpen = isPanelOpen && panelView === 'chat';
    if (window.electronBrowser?.setChatOpen) {
      window.electronBrowser.setChatOpen(isChatOpen).catch((err) => {
        console.warn('[UI] Falha ao sincronizar estado de abertura do chat:', err);
      });
    }
  }, [isPanelOpen, panelView]);

  // Handle panel resizing
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const newWidth = window.innerWidth - e.clientX;
      const minWidth = 300;
      const maxWidth = window.innerWidth * 0.5; // 50% max
      const clampedWidth = Math.max(minWidth, Math.min(newWidth, maxWidth));
      setPanelWidth(clampedWidth);

      // Update BrowserView layout in real-time
      if (window.electronBrowser && isPanelOpen) {
        window.electronBrowser.updateLayout(clampedWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, isPanelOpen]);

  const handleResizeStart = () => {
    if (!agentBusy) {
      setIsResizing(true);
    }
  };

  const handleLocaleChange = useCallback((locale: Locale) => {
    setSettings((prev) => ({ ...prev, language: locale }));
  }, []);

  const t = (key: Parameters<typeof translateForLocale>[1], params?: Record<string, string | number>) =>
    translateForLocale(settings.language, key, params);

  const isMac = window.electronBrowser?.isMac ?? (typeof navigator !== 'undefined' && navigator.platform.toUpperCase().indexOf('MAC') >= 0);

  return (
    <I18nProvider locale={settings.language} onLocaleChange={handleLocaleChange}>
      <div className={`app ${isMac ? 'app--mac' : 'app--non-mac'}`}>
      {/* Browser View */}
      <div
        className="app__browser"
        style={{
          width: isPanelOpen ? `calc(100% - ${panelWidth}px)` : '100%',
          transition: isResizing ? 'none' : 'width 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      >
        <NativeBrowserView
          onNavigate={handleNavigate}
          isLocked={agentBusy}
          cdpConnected={cdpConnected}
          recoverableCrash={recoverableCrash}
          onRestoreCrash={handleRestoreCrash}
          onDiscardCrash={handleDiscardCrash}
        />
      </div>

      {/* Panel */}
      <div
        className={`app__panel ${isPanelOpen ? 'app__panel--open' : ''}`}
        style={{
          width: isPanelOpen ? `${panelWidth}px` : '0px',
          transition: isResizing
            ? 'none'
            : 'transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), width 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
          overflow: 'hidden'
        }}
      >
        {/* Resize Handle */}
        <div
          className={`app__panel-resize-handle ${agentBusy ? 'app__panel-resize-handle--locked' : ''}`}
          onMouseDown={handleResizeStart}
          style={{ cursor: agentBusy ? 'not-allowed' : 'col-resize' }}
        />
        <div className="app__panel-header">
          <div className="app__panel-tabs">
            <button
            className={`app__panel-tab ${panelView === 'chat' ? 'app__panel-tab--active' : ''}`}
            onClick={() => setPanelView('chat')}
          >
            <Icon name="sparkles" size={18} />
            <span>{t('app.tabs.chat')}</span>
          </button>
          <button
            className={`app__panel-tab ${panelView === 'settings' ? 'app__panel-tab--active' : ''}`}
            onClick={() => setPanelView('settings')}
          >
            <Icon name="settings" size={18} />
            <span>{t('app.tabs.settings')}</span>
          </button>
        </div>
        <button
          className="app__panel-close"
          onClick={togglePanel}
          aria-label={t('app.closePanel')}
          disabled={agentBusy}
          style={{ opacity: agentBusy ? 0.5 : 1, cursor: agentBusy ? 'not-allowed' : 'pointer' }}
        >
          <Icon name="close" size={16} />
        </button>
        </div>
        <div className="app__panel-content">
          {panelView === 'chat' && (
            <ChatPanel
              messages={messages}
              onSendMessage={handleSendMessage}
              onAbortAgent={handleAbortAgent}
              connectionStatus={connectionStatus}
              agentBusy={agentBusy}
              lastAction={lastAgentAction}
              lastThinking={lastThinking}
              thinkingOpen={isThinkingOpen}
              onToggleThinking={() => setIsThinkingOpen((prev) => !prev)}
              permissionRequest={permissionRequest}
              onPermissionDecision={(approved) => {
                if (permissionRequest && window.electronBrowser?.resolvePermission) {
                  void window.electronBrowser.resolvePermission(permissionRequest.id, approved);
                  setPermissionRequest(null);
                }
              }}
              currentModel={{
                provider: settings.provider,
                model: settings.models.controller,
              }}
            />
          )}
          {panelView === 'settings' && (
            <SettingsPanel
              settings={settings}
              onSettingsChange={setSettings}
              onToggleAiControl={handleToggleAiControl}
              onToggleSimulateHuman={handleToggleSimulateHuman}
              onToggleEmbeddedModels={handleToggleEmbeddedModels}
            />
          )}
        </div>
      </div>

      {sitePermissionPrompt && (
        <SitePermissionsPrompt
          prompt={sitePermissionPrompt}
          onResolve={handleResolveSitePermission}
        />
      )}

      {isPrivacyManagerOpen && (
        <PrivacyManagerPanel
          onClose={() => setIsPrivacyManagerOpen(false)}
        />
      )}

      {isHistoryOpen && (
        <HistoryPanel
          isOpen={isHistoryOpen}
          onClose={() => setIsHistoryOpen(false)}
          onNavigate={handleNavigate}
        />
      )}

      {isDownloadsOpen && (
        <DownloadsPanel
          isOpen={isDownloadsOpen}
          onClose={() => setIsDownloadsOpen(false)}
        />
      )}
      </div>
    </I18nProvider>
  );

};


export default App;

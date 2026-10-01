import React, { useCallback, useEffect, useState } from 'react';
import ChatPanel, { ChatMessage } from './ChatPanel';
import SettingsPanel, { SettingsState } from './SettingsPanel';
import NativeBrowserView from './NativeBrowserView';
import TabBar, { Tab } from './TabBar';
import Icon from './Icon';
import './styles.css';
import { getDefaultLocale, I18nProvider } from './i18n';
import type { ProfileContext, ProfileMetadata } from '../profiles/schemas';

const SETTINGS_KEY = 'abytu-browser-settings';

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
  allowRemoteScreenshotAnalysis: false,
  language: getDefaultLocale(),
};

interface AgentPermissionPrompt {
  id: string;
  command: { type: string; data?: Record<string, unknown> };
  risk: 'read' | 'reversible' | 'mutating' | 'sensitive';
  description: string;
  createdAt: number;
  expiresAt: number;
  taskId?: string;
  actionId?: string;
  pageGeneration?: number;
  currentUrl?: string;
  target?: { tagName?: string; role?: string; name?: string; ariaLabel?: string; text?: string };
}

const loadSettings = (): SettingsState => {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as SettingsState;
    return { ...DEFAULT_SETTINGS, ...parsed, language: parsed.language ?? DEFAULT_SETTINGS.language };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

export const App: React.FC = () => {
  const [settings, setSettings] = useState<SettingsState>(() => loadSettings());

  const handleSettingsChange = useCallback((nextSettings: SettingsState) => {
    setSettings(nextSettings);
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(nextSettings));
    } catch {
      // Local settings will be synchronized with Electron on the next change.
    }
    if (window.electronBrowser?.updateSettings) {
      window.electronBrowser.updateSettings(nextSettings).catch((err: any) => {
        console.warn('[App] Erro ao sincronizar configurações com o backend:', err);
      });
    }
  }, []);

  // Sincronizar configurações com o backend ao inicializar
  useEffect(() => {
    const api = window.electronBrowser;
    if (!api?.getSettings) return;
    api.getSettings().then((res: any) => {
      if (res?.success && res.settings) {
        setSettings((prev) => {
          const merged = { ...prev, ...res.settings };
          try {
            window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
          } catch {
            // Settings remain usable if the renderer storage quota is full.
          }
          return merged;
        });
      }
    }).catch(() => {});
  }, []);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'open' | 'closed' | 'error'>('connecting');
  const [agentBusy, setAgentBusy] = useState(false);
  const [lastAgentAction, setLastAgentAction] = useState<string | null>(null);
  const [lastThinking, setLastThinking] = useState<string | null>(null);
  const [isThinkingOpen, setIsThinkingOpen] = useState(false);

  // Profiles (Spaces) State
  const [profiles, setProfiles] = useState<ProfileMetadata[]>([]);
  const [currentProfile, setCurrentProfile] = useState<ProfileContext | null>(null);

  // Left Arc Sidebar State
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(260); // min 200, max 450
  const [isDraggingLeftSidebar, setIsDraggingLeftSidebar] = useState(false);

  // Right Oyvyo Agent Panel State
  const [isAgentPanelOpen, setIsAgentPanelOpen] = useState(false);
  const [agentPanelWidth, setAgentPanelWidth] = useState(340); // min 280, max 600
  const [isDraggingAgentPanel, setIsDraggingAgentPanel] = useState(false);

  // Modals & Overlays
  const [isCommandBarOpen, setIsCommandBarOpen] = useState(false);
  const [commandSearchQuery, setCommandSearchQuery] = useState('');
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsActiveTab, setSettingsActiveTab] = useState('tab-ai-models');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [permissionPrompt, setPermissionPrompt] = useState<AgentPermissionPrompt | null>(null);

  const isMac = window.electronBrowser?.isMac ?? (typeof navigator !== 'undefined' && navigator.platform.toUpperCase().indexOf('MAC') >= 0);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 3200);
  }, []);

  const resolveAgentPermission = useCallback(async (approved: boolean, reason?: string) => {
    const pending = permissionPrompt;
    if (!pending || !window.electronBrowser?.resolvePermission) return;
    const result = await window.electronBrowser.resolvePermission(pending.id, approved, reason);
    if (!result?.success) {
      setPermissionPrompt((current) => current?.id === pending.id ? null : current);
      showToast('A solicitação de autorização expirou ou já foi encerrada.');
    }
  }, [permissionPrompt, showToast]);

  const syncLayout = useCallback((agentOpen: boolean, width: number) => {
    if (window.electronBrowser?.updateLayout) {
      window.electronBrowser.updateLayout(agentOpen ? width : 0);
    }
  }, []);

  // Left Sidebar Resize Drag Handling
  const handleLeftSidebarResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsDraggingLeftSidebar(true);
    window.electronBrowser?.setOverlayState?.('dragging-resizer', true);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const newWidth = Math.min(Math.max(moveEvent.clientX, 180), 480);
      setSidebarWidth(newWidth);
    };

    const onMouseUp = () => {
      setIsDraggingLeftSidebar(false);
      window.electronBrowser?.setOverlayState?.('dragging-resizer', false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Right Agent Panel Resize Drag Handling
  const handleAgentPanelResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsDraggingAgentPanel(true);
    window.electronBrowser?.setOverlayState?.('dragging-resizer', true);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const newWidth = Math.min(Math.max(window.innerWidth - moveEvent.clientX, 260), 650);
      setAgentPanelWidth(newWidth);
      syncLayout(true, newWidth);
    };

    const onMouseUp = () => {
      setIsDraggingAgentPanel(false);
      window.electronBrowser?.setOverlayState?.('dragging-resizer', false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const toggleSidebar = useCallback(() => {
    setIsSidebarCollapsed((prev) => !prev);
  }, []);

  const toggleAgentPanel = useCallback(() => {
    const next = !isAgentPanelOpen;
    setIsAgentPanelOpen(next);
    syncLayout(next, agentPanelWidth);
    window.electronBrowser?.setChatOpen?.(next).catch(() => {});
  }, [isAgentPanelOpen, agentPanelWidth, syncLayout]);

  const openSettings = useCallback((tab = 'tab-ai-models') => {
    setSettingsActiveTab(tab);
    setIsSettingsModalOpen(true);
  }, []);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        setIsCommandBarOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        openSettings('tab-ai-models');
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === 'Escape') {
        if (permissionPrompt) {
          e.preventDefault();
          void resolveAgentPermission(false, 'Consentimento fechado pelo usuário.');
        }
        setIsCommandBarOpen(false);
        setIsSettingsModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openSettings, toggleSidebar, permissionPrompt, resolveAgentPermission]);

  // Load and Listen to Profiles
  const loadProfiles = useCallback(async () => {
    if (!window.electronBrowser) return;
    try {
      if (window.electronBrowser.listProfiles) {
        const res = await window.electronBrowser.listProfiles();
        if (res?.success && res.profiles) {
          setProfiles(res.profiles);
        }
      }
      if (window.electronBrowser.getCurrentProfile) {
        const pRes = await window.electronBrowser.getCurrentProfile();
        if (pRes?.success && pRes.profile) {
          setCurrentProfile(pRes.profile);
        }
      }
    } catch (err) {
      console.warn('[Profiles] Erro ao carregar perfis:', err);
    }
  }, []);

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  const handleSwitchProfile = async (profileId: string) => {
    if (profileId === currentProfile?.id) return;
    if (window.electronBrowser?.switchProfile) {
      await window.electronBrowser.switchProfile(profileId);
      await loadProfiles();
      showToast('Perfil alternado com sucesso');
    }
  };

  // Load Tab List & listeners
  useEffect(() => {
    if (!window.electronBrowser) return;

    window.electronBrowser.getTabList().then((res) => {
      setTabs(res.tabs);
      setActiveTabId(res.activeTabId);
    }).catch(() => {});

    const unsubTabs = window.electronBrowser.onTabsUpdated((data) => {
      setTabs(data.tabs);
      setActiveTabId(data.activeTabId);
    });

    const unsubTab = window.electronBrowser.onTabUpdated?.((data) => {
      setTabs((prev) => prev.map((t) => (t.id === data.id ? { ...t, ...data } : t)));
    });

    const unsubSnap = window.electronBrowser.onNavigationSnapshotChanged?.((snapshot) => {
      if (snapshot?.tabId) {
        setTabs((prev) =>
          prev.map((t) => (t.id === snapshot.tabId ? { ...t, url: snapshot.committedUrl || t.url, snapshot } : t))
        );
      }
    });

    const unsubLoad = window.electronBrowser.onTabLoading?.((data) => {
      setTabs((prev) => prev.map((t) => (t.id === data.tabId ? { ...t, isLoading: data.isLoading } : t)));
    });

    return () => {
      unsubTabs?.();
      unsubTab?.();
      unsubSnap?.();
      unsubLoad?.();
    };
  }, []);

  // Listen to Agent Status, CDP status, and Messages from backend
  useEffect(() => {
    const api = window.electronBrowser;
    if (!api) return;

    if (api.checkCDP) {
      api.checkCDP().then(() => {
        setConnectionStatus('open');
      }).catch(() => {
        setConnectionStatus('open');
      });
    } else {
      setConnectionStatus('open');
    }

    const unsubAgent = api.onAgentStatus?.((data: any) => {
      if (typeof data.busy === 'boolean') {
        setAgentBusy(data.busy);
      }
      if (data.lastAction) {
        setLastAgentAction(data.lastAction);
      }
      if (data.progress) {
        if (data.progress.thinking) {
          setLastThinking(data.progress.thinking);
        }
        if (data.progress.action) {
          setLastAgentAction(data.progress.action);
        }
      }
      setConnectionStatus('open');
    });

    const unsubCdp = api.onCdpStatus?.(() => {
      setConnectionStatus('open');
    });

    const unsubMsgs = api.onTabMessagesUpdated?.((data: any) => {
      if (data?.tabId === activeTabId || !data?.tabId) {
        if (Array.isArray(data.messages)) {
          setMessages(data.messages);
        }
      }
    });
    const unsubPermissionRequest = api.onPermissionRequest?.((request: AgentPermissionPrompt) => {
      if (request && typeof request.id === 'string' && typeof request.expiresAt === 'number') {
        setPermissionPrompt(request);
      }
    });
    const unsubPermissionSettled = api.onPermissionSettled?.((settled: { requestId: string; approved: boolean; reason?: string }) => {
      if (!settled.approved) showToast(`${settled.reason || 'A ação foi recusada ou cancelada.'} O agente não a executou.`);
      setPermissionPrompt((current) => {
        if (current?.id !== settled.requestId) return current;
        return null;
      });
    });

    return () => {
      unsubAgent?.();
      unsubCdp?.();
      unsubMsgs?.();
      unsubPermissionRequest?.();
      unsubPermissionSettled?.();
    };
  }, [activeTabId, showToast]);

  // Sync Overlay States with Main process
  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('settings-modal', isSettingsModalOpen);
    }
    return () => { void window.electronBrowser?.setOverlayState?.('settings-modal', false); };
  }, [isSettingsModalOpen]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('command-bar', isCommandBarOpen);
    }
    return () => { void window.electronBrowser?.setOverlayState?.('command-bar', false); };
  }, [isCommandBarOpen]);

  // Handle Tab clicks
  const handleTabClick = (tabId: string) => {
    setActiveTabId(tabId);
    if (window.electronBrowser?.switchTab) {
      window.electronBrowser.switchTab(tabId).catch(console.error);
    }
  };

  const handleTabClose = (tabId: string) => {
    if (window.electronBrowser?.closeTab) {
      window.electronBrowser.closeTab(tabId).catch(console.error);
    }
  };

  const handleNewTab = () => {
    if (window.electronBrowser?.createTab) {
      window.electronBrowser.createTab().catch(console.error);
    }
  };

  const handleReorderTabs = (orderedTabIds: string[]) => {
    if (window.electronBrowser?.reorderTabs) {
      window.electronBrowser.reorderTabs(orderedTabIds).catch(console.error);
    }
  };

  const handleNavigate = (url: string) => {
    if (window.electronBrowser?.navigate) {
      window.electronBrowser.navigate(url).catch(console.error);
    }
  };

  const handleSendMessage = async (text: string) => {
    if (!activeTabId) return;

    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, role: 'user', content: text, text },
    ]);

    setAgentBusy(true);
    setConnectionStatus('open');
    window.electronBrowser?.setChatOpen?.(true).catch(() => {});

    if (window.electronBrowser?.sendChat) {
      try {
        const res = await window.electronBrowser.sendChat(text);
        if (res && !res.success && res.error) {
          setMessages((prev) => [
            ...prev,
            { id: `system-${Date.now()}`, role: 'assistant', content: res.error ?? 'Erro ao processar mensagem.', text: res.error ?? 'Erro ao processar mensagem.' },
          ]);
        }
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          { id: `system-${Date.now()}`, role: 'assistant', content: `Erro ao enviar: ${String(err)}`, text: `Erro ao enviar: ${String(err)}` },
        ]);
      } finally {
        setAgentBusy(false);
      }
    } else {
      setAgentBusy(false);
    }
  };

  const handleAbortAgent = async () => {
    if (window.electronBrowser?.abortAgent) {
      await window.electronBrowser.abortAgent();
    }
    setAgentBusy(false);
  };

  return (
    <I18nProvider locale={settings.language} onLocaleChange={(l) => setSettings((s) => ({ ...s, language: l }))}>
      <div className="browser-frame">
        {/* ========================================================= */}
        {/* 1. LEFT ARC-STYLE VERTICAL SIDEBAR                        */}
        {/* ========================================================= */}
        <aside
          className={`sidebar ${isSidebarCollapsed ? 'collapsed' : ''}`}
          style={{ width: isSidebarCollapsed ? 0 : sidebarWidth }}
        >
          {/* Real macOS Window Controls Alignment & Collapse Button */}
          <div className="sidebar-header">
            {isMac ? (
              <div
                className="traffic-lights-spacer"
                style={{ width: 72, height: '100%', WebkitAppRegion: 'drag' } as any}
                title="Janela"
              />
            ) : (
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent)' }}>Oyvyo</div>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={toggleSidebar}
              title="Recolher barra lateral (Cmd+S)"
              style={{ width: 28, height: 28 }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect width="18" height="18" x="3" y="3" rx="2" />
                <path d="M9 3v18" />
                <path d="m14 9-3 3 3 3" />
              </svg>
            </button>
          </div>

          {/* Command Bar Pill (⌘T) */}
          <div className="command-pill" onClick={() => setIsCommandBarOpen(true)}>
            <Icon name="sparkles" size={13} />
            <span>Buscar ou comando...</span>
            <kbd>⌘T</kbd>
          </div>

          {/* Pinned Web Apps Grid (Only shown if there are pinned tabs) */}
          {tabs.filter((t) => t.isPinned).length > 0 && (
            <div className="pinned-apps">
              {tabs
                .filter((t) => t.isPinned)
                .map((tab) => (
                  <div
                    key={tab.id}
                    className={`app-icon-tile ${activeTabId === tab.id ? 'active' : ''}`}
                    title={tab.title || tab.url}
                    onClick={() => handleTabClick(tab.id)}
                  >
                    {tab.favicon ? (
                      <img src={tab.favicon} alt="" style={{ width: 18, height: 18, borderRadius: 4 }} />
                    ) : (
                      <span style={{ fontSize: 12, fontWeight: 600 }}>{(tab.title || tab.url || 'A').charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                ))}
            </div>
          )}

          {/* Scrollable Tabs List */}
          <TabBar
            tabs={tabs}
            activeTabId={activeTabId}
            onTabClick={handleTabClick}
            onTabClose={handleTabClose}
            onNewTab={handleNewTab}
            onReorderTabs={handleReorderTabs}
          />

          {/* Spaces Bar Switcher (Real Profile Switcher) */}
          <div className="spaces-bar">
            {profiles.length > 0 ? (
              profiles.slice(0, 3).map((p) => (
                <div
                  key={p.id}
                  className={`space-pill ${currentProfile?.id === p.id ? 'active' : ''}`}
                  onClick={() => handleSwitchProfile(p.id)}
                  title={`Espaço: ${p.name}`}
                >
                  {p.name}
                </div>
              ))
            ) : (
              <>
                <div className="space-pill active">Pesquisa IA</div>
                <div className="space-pill">Engenharia</div>
                <div className="space-pill">Pessoal</div>
              </>
            )}
          </div>

          {/* Sidebar Footer */}
          <div className="sidebar-footer">
            <div className="user-profile-badge" onClick={() => openSettings('tab-profiles-spaces')} title="Gerenciar Perfis & Espaços">
              <div className="avatar-circle">
                {currentProfile?.name ? currentProfile.name.charAt(0).toUpperCase() : 'O'}
              </div>
              <span style={{ fontSize: 11, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {currentProfile?.name || 'Workspace Oyvyo'}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => openSettings('tab-profiles-spaces')}
              title="Perfis & Configurações (⌘,)"
              style={{ width: 28, height: 28 }}
            >
              <Icon name="settings" size={14} />
            </button>
          </div>
        </aside>

        {/* Left Sidebar Resize Handle (Drag & Drop) */}
        {!isSidebarCollapsed && (
          <div
            className={`resize-handle ${isDraggingLeftSidebar ? 'active' : ''}`}
            onMouseDown={handleLeftSidebarResizeStart}
            title="Arraste para redimensionar a barra lateral"
          />
        )}

        {/* ========================================================= */}
        {/* 2. CENTER FLOATING BROWSER CANVAS                         */}
        {/* ========================================================= */}
        <main className="browser-canvas">
          <NativeBrowserView
            isLocked={false}
            isSidebarCollapsed={isSidebarCollapsed}
            onToggleSidebar={toggleSidebar}
            isAgentOpen={isAgentPanelOpen}
            onToggleAgentPanel={toggleAgentPanel}
            onOpenSettings={() => openSettings('tab-ai-models')}
          />
        </main>

        {/* Right Agent Panel Resize Handle (Drag & Drop) */}
        {isAgentPanelOpen && (
          <div
            className={`resize-handle ${isDraggingAgentPanel ? 'active' : ''}`}
            onMouseDown={handleAgentPanelResizeStart}
            title="Arraste para redimensionar o painel do agente Oyvyo"
          />
        )}

        {/* ========================================================= */}
        {/* 3. RIGHT OYVYO AGENT COPILOT PANEL                        */}
        {/* ========================================================= */}
        <aside
          className={`agent-sidebar ${isAgentPanelOpen ? '' : 'hidden'}`}
          style={{ width: isAgentPanelOpen ? agentPanelWidth : 0 }}
        >
          {isAgentPanelOpen && (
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
              currentModel={{
                provider: settings.provider,
                model: settings.models.controller,
              }}
            />
          )}
        </aside>

        {/* ========================================================= */}
        {/* 4. MODALS & DIALOGS                                       */}
        {/* ========================================================= */}

        {/* Arc Command Bar (⌘T) */}
        <div
          className={`command-modal-overlay ${isCommandBarOpen ? 'active' : ''}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsCommandBarOpen(false);
          }}
        >
          <div className="command-dialog">
            <div className="command-search-head">
              <Icon name="sparkles" size={18} />
              <input
                type="text"
                value={commandSearchQuery}
                placeholder="Navegar para URL ou comandar o Agente Oyvyo..."
                onChange={(e) => setCommandSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && commandSearchQuery.trim()) {
                    handleNavigate(commandSearchQuery.trim());
                    setIsCommandBarOpen(false);
                    setCommandSearchQuery('');
                  }
                }}
                autoFocus
              />
              <kbd>ESC para fechar</kbd>
            </div>
            <div className="command-results-list">
              <div
                className="command-row selected"
                onClick={() => {
                  toggleAgentPanel();
                  setIsCommandBarOpen(false);
                }}
              >
                <Icon name="sparkles" size={14} />
                <span>Alternar Painel do <strong>Agente Oyvyo</strong></span>
                <kbd>Painel</kbd>
              </div>
              <div
                className="command-row"
                onClick={() => {
                  openSettings('tab-ai-models');
                  setIsCommandBarOpen(false);
                }}
              >
                <Icon name="settings" size={14} />
                <span>Abrir <strong>Configurações de IA & Modelos</strong></span>
                <kbd>⌘,</kbd>
              </div>
              <div
                className="command-row"
                onClick={() => {
                  handleNewTab();
                  setIsCommandBarOpen(false);
                }}
              >
                <Icon name="plus" size={14} />
                <span>Criar <strong>Nova Aba</strong></span>
                <kbd>⌘N</kbd>
              </div>
            </div>
          </div>
        </div>

        {/* Complete Settings Modal Window (⌘,) */}
        <div
          className={`settings-modal-overlay ${isSettingsModalOpen ? 'active' : ''}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsSettingsModalOpen(false);
          }}
        >
          <div className="settings-window">
            <div className="settings-window-header">
              <div className="settings-window-title">
                <Icon name="settings" size={16} />
                <span>Configurações — Oyvyo Browser</span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setIsSettingsModalOpen(false)}
                style={{ width: 28, height: 28 }}
                title="Fechar (ESC)"
              >
                <Icon name="close" size={12} />
              </button>
            </div>

            <div className="settings-body-layout">
              <nav className="settings-nav">
                <div
                  className={`settings-nav-item ${settingsActiveTab === 'tab-ai-models' ? 'active' : ''}`}
                  onClick={() => setSettingsActiveTab('tab-ai-models')}
                >
                  <Icon name="sparkles" size={16} />
                  <span>Agente Oyvyo & IA</span>
                </div>
                <div
                  className={`settings-nav-item ${settingsActiveTab === 'tab-browser-general' ? 'active' : ''}`}
                  onClick={() => setSettingsActiveTab('tab-browser-general')}
                >
                  <Icon name="globe" size={16} />
                  <span>Navegador & Geral</span>
                </div>
                <div
                  className={`settings-nav-item ${settingsActiveTab === 'tab-search-engines' ? 'active' : ''}`}
                  onClick={() => setSettingsActiveTab('tab-search-engines')}
                >
                  <Icon name="search" size={16} />
                  <span>Mecanismos de Busca</span>
                </div>
                <div
                  className={`settings-nav-item ${settingsActiveTab === 'tab-downloads' ? 'active' : ''}`}
                  onClick={() => setSettingsActiveTab('tab-downloads')}
                >
                  <Icon name="download" size={16} />
                  <span>Downloads</span>
                </div>
                <div
                  className={`settings-nav-item ${settingsActiveTab === 'tab-profiles-spaces' ? 'active' : ''}`}
                  onClick={() => setSettingsActiveTab('tab-profiles-spaces')}
                >
                  <Icon name="profile" size={16} />
                  <span>Perfis & Espaços</span>
                </div>
                <div
                  className={`settings-nav-item ${settingsActiveTab === 'tab-security-privacy' ? 'active' : ''}`}
                  onClick={() => setSettingsActiveTab('tab-security-privacy')}
                >
                  <Icon name="shield" size={16} />
                  <span>Segurança & Decision Gate</span>
                </div>
              </nav>

              <div className="settings-content-pane">
                <SettingsPanel
                  settings={settings}
                  onSettingsChange={handleSettingsChange}
                  onToggleAiControl={(en) => handleSettingsChange({ ...settings, aiControlEnabled: en })}
                  onToggleSimulateHuman={(en) => handleSettingsChange({ ...settings, simulateHuman: en })}
                  activeTab={settingsActiveTab}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Global Resizing Overlay to catch mousemove outside windows */}
        {(isDraggingLeftSidebar || isDraggingAgentPanel) && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 99999,
              cursor: 'col-resize',
              userSelect: 'none',
              background: 'transparent',
            }}
          />
        )}

        {permissionPrompt && (
          <div
            className="agent-permission-overlay"
            role="presentation"
            onClick={(event) => {
              if (event.target === event.currentTarget) void resolveAgentPermission(false, 'Consentimento fechado pelo usuário.');
            }}
          >
            <section className="agent-permission-dialog" role="alertdialog" aria-modal="true" aria-labelledby="agent-permission-title" aria-describedby="agent-permission-description">
              <div className="agent-permission-heading">
                <span className="agent-permission-icon"><Icon name="shield" size={18} /></span>
                <div>
                  <h2 id="agent-permission-title">Autorizar ação do agente?</h2>
                  <p>Revise a ação e o alvo antes de permitir a execução.</p>
                </div>
              </div>
              <div className="agent-permission-details" id="agent-permission-description">
                <div><span>Ação</span><strong>{permissionPrompt.command.type}</strong></div>
                <div><span>Alvo</span><strong>{permissionPrompt.target?.ariaLabel || permissionPrompt.target?.text || permissionPrompt.target?.name || permissionPrompt.description}</strong></div>
                {permissionPrompt.currentUrl && <div><span>Página</span><strong className="agent-permission-url">{permissionPrompt.currentUrl}</strong></div>}
                <div><span>Risco</span><strong className={`agent-permission-risk risk-${permissionPrompt.risk}`}>{permissionPrompt.risk}</strong></div>
                {permissionPrompt.taskId && <div><span>Tarefa</span><strong>{permissionPrompt.taskId}</strong></div>}
                {permissionPrompt.actionId && <div><span>Referência</span><strong>{permissionPrompt.actionId} · geração {permissionPrompt.pageGeneration ?? '—'}</strong></div>}
                <div><span>Expira</span><strong>{new Date(permissionPrompt.expiresAt).toLocaleTimeString()}</strong></div>
              </div>
              <div className="agent-permission-actions">
                <button type="button" className="btn btn-secondary" onClick={() => void resolveAgentPermission(false, 'Ação recusada pelo usuário.')}>Recusar</button>
                <button type="button" className="btn btn-primary" onClick={() => void resolveAgentPermission(true)} autoFocus>Permitir esta ação</button>
              </div>
            </section>
          </div>
        )}

        {/* Floating Toast Notification */}
        {toastMessage && (
          <div className="success-toast show">
            <span style={{ color: 'var(--success)', fontWeight: 700 }}>✓</span>
            <span>{toastMessage}</span>
          </div>
        )}
      </div>
    </I18nProvider>
  );
};

export default App;

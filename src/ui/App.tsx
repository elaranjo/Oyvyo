import type { ChatInput } from '../security/ipc_contracts';
import { reduceAgentActivity, type AgentActivity } from './agent_activity';
import { logUiError } from './safe_error_log';
import { observeAgentStatus, parseInteractionWaitProgress, reduceInteractionWait } from './interaction_wait';
import type { InteractionWaitProgress } from '../agents/task_contracts';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { confirmTranscriptDelivery } from './chat_delivery';
import ChatPanel, { AgentPermissionRequest, ChatMessage } from './ChatPanel';
import SettingsPanel, { SettingsState } from './SettingsPanel';
import NativeBrowserView from './NativeBrowserView';
import TabBar, { Tab } from './TabBar';
import { SitePermissionsPrompt, type SitePermissionPromptData } from './SitePermissionsPrompt';
import Icon from './Icon';
import './styles.css';
import { getDefaultLocale, I18nProvider, translateForLocale } from './i18n';
import { matchingCommandActions, resolveCommandInput, type CommandActionId } from './command_bar';
import type { ProfileContext, ProfileMetadata } from '../profiles/schemas';
import { rendererSettingsJson } from './settings_storage';

const SETTINGS_KEY = 'abytu-browser-settings';
const SETTINGS_READ_TIMEOUT_MS = 8_000;

/** Only read-only startup calls use this deadline; writes must settle before editing. */
async function readSettingsWithDeadline<T>(read: () => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(read),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), SETTINGS_READ_TIMEOUT_MS); }),
    ]);
  } catch { return null; }
  finally { if (timer) clearTimeout(timer); }
}

const DEFAULT_SETTINGS: SettingsState = {
  provider: 'ollama',
  ollamaUrl: 'http://localhost:11434',
  models: {
    controller: 'llama3.2',
    action: 'llama3.2',
  },
  simulateHuman: true,
  aiControlEnabled: false,
  apiKey: undefined,
  anthropicApiKey: undefined,
  geminiApiKey: undefined,
  openaiApiKey: undefined,
  aiControlConsentAt: undefined,
  allowRemoteScreenshotAnalysis: false,
  language: getDefaultLocale(),
  theme: 'light',
};

const loadSettings = (): SettingsState => {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as SettingsState;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      models: {
        controller: parsed.models?.controller ?? DEFAULT_SETTINGS.models.controller,
        action: parsed.models?.action ?? DEFAULT_SETTINGS.models.action,
      },
      language: parsed.language ?? DEFAULT_SETTINGS.language,
      theme: parsed.theme ?? DEFAULT_SETTINGS.theme,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

export const App: React.FC = () => {
  const [settings, setSettings] = useState<SettingsState>(() => loadSettings());
  const [settingsPersistenceError, setSettingsPersistenceError] = useState<string | null>(null);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsLoadFailed, setSettingsLoadFailed] = useState(false);
  const [settingsLoadAttempt, setSettingsLoadAttempt] = useState(0);
  const settingsRef = useRef(settings);
  const settingsSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingsSaveSequenceRef = useRef(0);

  const handleSettingsChange = useCallback((nextSettings: SettingsState) => {
    const previousSettings = settingsRef.current;
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    try {
      window.localStorage.setItem(SETTINGS_KEY, rendererSettingsJson(nextSettings, window.localStorage.getItem(SETTINGS_KEY)));
    } catch {
      // Local settings will be synchronized with Electron on the next change.
    }
    const credentialFields = ['apiKey', 'anthropicApiKey', 'geminiApiKey', 'openaiApiKey'] as const;
    const credentialsChanged = credentialFields.some((field) => previousSettings[field] !== nextSettings[field]);
    const withoutCredentials = (value: SettingsState) => {
      const { apiKey, anthropicApiKey, geminiApiKey, openaiApiKey, ...rest } = value;
      void apiKey;
      void anthropicApiKey;
      void geminiApiKey;
      void openaiApiKey;
      return rest;
    };
    const onlyCredentialsChanged = credentialsChanged &&
      JSON.stringify(withoutCredentials(previousSettings)) === JSON.stringify(withoutCredentials(nextSettings));

    if (settingsSaveTimerRef.current) {
      clearTimeout(settingsSaveTimerRef.current);
      settingsSaveTimerRef.current = null;
    }

    const persistSettings = (snapshot: SettingsState) => {
      if (!window.electronBrowser?.updateSettings) return;
      const requestSequence = ++settingsSaveSequenceRef.current;
      const legacyAtRequest: Partial<Record<(typeof credentialFields)[number], string>> = {};
      try {
        const prior: unknown = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}');
        if (prior && typeof prior === 'object' && !Array.isArray(prior)) for (const field of credentialFields) {
          const value = (prior as Record<string, unknown>)[field];
          if (snapshot[field] === '' && typeof value === 'string' && value) legacyAtRequest[field] = value;
        }
      } catch { /* Do not remove a legacy value we cannot identify. */ }
      window.electronBrowser.updateSettings(snapshot).catch((err: any) => {
        logUiError('[App] Erro ao sincronizar configurações com o backend', err, 'warn');
        if (requestSequence === settingsSaveSequenceRef.current) {
          setSettingsPersistenceError('Não foi possível confirmar a gravação das configurações. Verifique o acesso ao armazenamento seguro do sistema.');
        }
      }).then((result: any) => {
        if (requestSequence !== settingsSaveSequenceRef.current) return;
        if (result?.success) {
          setSettingsPersistenceError(null);
          const cleared: typeof legacyAtRequest = {};
          for (const field of credentialFields) if (settingsRef.current[field] === '' && legacyAtRequest[field]) cleared[field] = legacyAtRequest[field];
          if (Object.keys(cleared).length) {
            try {
              window.localStorage.setItem(SETTINGS_KEY, rendererSettingsJson(settingsRef.current, window.localStorage.getItem(SETTINGS_KEY),
                { settings: {}, fields: [], cleared }));
            } catch {
              setSettingsPersistenceError('A chave protegida foi removida, mas não foi possível apagar a cópia antiga no navegador.');
            }
          }
        }
        else if (result?.error === 'CREDENTIAL_STORAGE_UNAVAILABLE') {
          setSettingsPersistenceError('O armazenamento seguro do sistema recusou a gravação. A chave funciona apenas nesta sessão e não foi gravada.');
        } else if (result?.error === 'INVALID_OLLAMA_ENDPOINT') {
          setSettingsPersistenceError('URL Ollama inválida: use HTTP(S) sem usuário, senha, parâmetros ou fragmento.');
        } else if (result?.error === 'SCREENSHOT_POLICY_PERSISTENCE_FAILED') {
          setSettingsPersistenceError('Não foi possível confirmar a autorização para envio de screenshots. Confira as configurações antes de continuar.');
        } else if (result && !result.success) {
          setSettingsPersistenceError('Não foi possível gravar as configurações. Tente novamente.');
        }
      });
    };

    if (onlyCredentialsChanged) {
      // Password inputs emit one update per keystroke. Wait until the user
      // finishes typing so Keychain is asked to encrypt the completed key once.
      settingsSaveTimerRef.current = setTimeout(() => {
        settingsSaveTimerRef.current = null;
        persistSettings(settingsRef.current);
      }, 600);
    } else {
      persistSettings(nextSettings);
    }

    if (nextSettings.theme && nextSettings.theme !== previousSettings.theme) {
      window.electronBrowser?.updateBrowserSettings?.({
        appearance: { theme: nextSettings.theme },
      }).catch(() => {});
    }
  }, []);

  // Aplicar tema (claro / escuro / sistema) no elemento raiz
  useEffect(() => {
    const mode = settings.theme ?? 'light';
    const root = document.documentElement;
    if (mode !== 'system') {
      root.setAttribute('data-theme', mode);
      return;
    }
    const mq = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
    const applySystemTheme = () => {
      root.setAttribute('data-theme', mq?.matches ? 'dark' : 'light');
    };
    applySystemTheme();
    if (!mq) return;
    mq.addEventListener('change', applySystemTheme);
    return () => mq.removeEventListener('change', applySystemTheme);
  }, [settings.theme]);

  // Sincronizar configurações com o backend ao inicializar
  useEffect(() => {
    let active = true;
    let loaded = false;
    setSettingsLoadFailed(false);
    const api = window.electronBrowser;
    if (!api?.getSettings) {
      setSettingsLoaded(true);
      return;
    }
    Promise.all([
      readSettingsWithDeadline(() => api.getSettings()),
      api.getBrowserSettings ? readSettingsWithDeadline(() => api.getBrowserSettings!()) : Promise.resolve(null),
    ]).then(async ([res, browserRes]: [any, any]) => {
      if (!active) return;
      const profileTheme = browserRes?.success ? browserRes.settings?.appearance?.theme : undefined;
      if (res?.success && res.settings) {
        setSettings((prev) => {
          const merged = {
            ...prev,
            ...res.settings,
            ...(profileTheme ? { theme: profileTheme } : {}),
          };
          settingsRef.current = merged;
          try {
            window.localStorage.setItem(SETTINGS_KEY, rendererSettingsJson(merged, window.localStorage.getItem(SETTINGS_KEY),
              { settings: res.settings, fields: Array.isArray(res.verifiedCredentialFields) ? res.verifiedCredentialFields : [] }));
          } catch {
            // Settings remain usable if the renderer storage quota is full.
          }
          return merged;
        });
        if (profileTheme && res.settings.theme !== profileTheme) {
          await api.updateSettings?.({ ...res.settings, theme: profileTheme }).catch(() => {});
        }
        if (!active) return;
        setSettingsPersistenceError(res.credentialStorageError === 'CREDENTIAL_STORAGE_UNAVAILABLE'
          ? 'O macOS não autorizou a leitura da chave salva no Keychain. O arquivo criptografado foi preservado; a chave não está disponível para o agente nesta sessão.'
          : null);
        if (!res.credentialStorageError && api.migrateLegacyCredentials) {
          const fields = ['apiKey', 'anthropicApiKey', 'geminiApiKey', 'openaiApiKey'] as const;
          let legacy: Record<string, unknown> = {};
          try { legacy = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { /* Preserve invalid storage. */ }
          const candidates: Record<string, string> = {};
          for (const field of fields) {
            if (!res.settings[field] && typeof legacy?.[field] === 'string' && legacy[field] && (legacy[field] as string).length <= 8192) candidates[field] = legacy[field] as string;
          }
          if (Object.keys(candidates).length) {
            const result = await api.migrateLegacyCredentials(candidates).catch(() => null);
            if (!active) return;
            if (result?.success && Array.isArray(result.migrated) && result.migrated.length) {
              setSettings(prev => {
                const next = { ...prev };
                const confirmed: string[] = [];
                for (const field of fields) {
                  if (result.migrated!.includes(field) && candidates[field] && (!prev[field] || prev[field] === candidates[field])) {
                    next[field] = candidates[field]; confirmed.push(field);
                  }
                }
                settingsRef.current = next;
                try {
                  window.localStorage.setItem(SETTINGS_KEY, rendererSettingsJson(next, window.localStorage.getItem(SETTINGS_KEY), { settings: next, fields: confirmed }));
                } catch { /* Keep the old copy if storage cannot be updated. */ }
                return next;
              });
            }
          }
        }
        loaded = true;
      } else if (profileTheme) {
        setSettings((prev) => {
          const merged = { ...prev, theme: profileTheme };
          settingsRef.current = merged;
          return merged;
        });
      } else if (res?.error === 'CREDENTIAL_STORAGE_UNAVAILABLE') {
        setSettingsPersistenceError('O armazenamento seguro do sistema está indisponível. Não foi possível recuperar a chave salva.');
      }
    }).catch(() => {}).finally(() => { if (active) { setSettingsLoaded(loaded); setSettingsLoadFailed(!loaded); } });
    return () => { active = false; };
  }, [settingsLoadAttempt]);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const chatSelection = useRef({ tabId: null as string | null, groups: new Map<string, string | undefined>() });
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'open' | 'closed' | 'error'>('connecting');
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentActivity, setAgentActivity] = useState<AgentActivity | null>(null);
  const [lastAgentAction, setLastAgentAction] = useState<string | null>(null);
  const [interactionWait, setInteractionWait] = useState<InteractionWaitProgress | null>(null);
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
  const [selectedCommandAction, setSelectedCommandAction] = useState<CommandActionId | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [commandPending, setCommandPending] = useState(false);
  const commandPendingRef = useRef(false);
  const commandInputRef = useRef<HTMLInputElement>(null);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsActiveTab, setSettingsActiveTab] = useState('tab-ai-models');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [permissionPrompt, setPermissionPrompt] = useState<AgentPermissionRequest | null>(null);
  const [sitePermissionPrompts, setSitePermissionPrompts] = useState<SitePermissionPromptData[]>([]);

  const isMac = window.electronBrowser?.isMac ?? (typeof navigator !== 'undefined' && navigator.platform.toUpperCase().indexOf('MAC') >= 0);
  const isPrivateWindow = Boolean(currentProfile?.partition?.startsWith('private:'));
  const commandText = (key: Parameters<typeof translateForLocale>[1]) => translateForLocale(settings.language, key);
  const commandLabels: Record<CommandActionId, string> = {
    'agent-panel': commandText('command.agentPanel'),
    settings: commandText('command.settings'),
    'new-tab': commandText('command.newTab'),
  };
  const matchingActions = matchingCommandActions(commandSearchQuery, commandLabels);

  const openCommandBar = useCallback(() => {
    setCommandSearchQuery('');
    setSelectedCommandAction(null);
    setCommandError(null);
    setIsCommandBarOpen(true);
  }, []);

  const closeCommandBar = useCallback((restorePageFocus = true) => {
    if (!isCommandBarOpen) return;
    setIsCommandBarOpen(false);
    setCommandError(null);
    if (restorePageFocus) {
      void Promise.resolve(window.electronBrowser?.setOverlayState?.('command-bar', false))
        .finally(() => window.electronBrowser?.focusActiveTab?.());
    }
  }, [isCommandBarOpen]);

  useEffect(() => window.electronBrowser?.onOpenCommandBar?.(openCommandBar), [openCommandBar]);

  useEffect(() => window.electronBrowser?.onCloseCommandBar?.(() => closeCommandBar()), [closeCommandBar]);

  useEffect(() => {
    if (isCommandBarOpen) requestAnimationFrame(() => commandInputRef.current?.focus());
  }, [isCommandBarOpen]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 3200);
  }, []);

  const resolveAgentPermission = useCallback(async (requestId: string, approved: boolean, reason?: string) => {
    if (permissionPrompt?.id !== requestId || !window.electronBrowser?.resolvePermission) return;
    const result = await window.electronBrowser.resolvePermission(requestId, approved, reason);
    if (!result?.success) {
      setPermissionPrompt((current) => current?.id === requestId ? null : current);
      showToast('A solicitação de autorização expirou ou já foi encerrada.');
    }
  }, [permissionPrompt, showToast]);

  const resolveSitePermissionPrompt = useCallback(async (
    requestId: string,
    decision: 'allow-once' | 'allow-always' | 'deny',
  ) => {
    setSitePermissionPrompts((current) => current.filter((prompt) => prompt.requestId !== requestId));
    try {
      const result = await window.electronBrowser?.resolveSitePermissionPrompt?.(requestId, decision);
      if (!result?.success) showToast('A solicitação de permissão expirou ou já foi encerrada.');
    } catch {
      showToast('Não foi possível registrar a decisão de permissão.');
    }
  }, [showToast]);

  const syncLayout = useCallback((agentOpen: boolean, width: number) => {
    if (window.electronBrowser?.updateLayout) {
      window.electronBrowser.updateLayout(agentOpen ? width : 0);
    }
  }, []);

  // Left Sidebar Resize Drag Handling
  const handleLeftSidebarResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingLeftSidebar(true);
  };

  // Right Agent Panel Resize Drag Handling
  const handleAgentPanelResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingAgentPanel(true);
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
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        openSettings('tab-ai-models');
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === 'Escape') {
        const sitePrompt = sitePermissionPrompts[0];
        if (sitePrompt) {
          e.preventDefault();
          void resolveSitePermissionPrompt(sitePrompt.requestId, 'deny');
        } else if (permissionPrompt) {
          e.preventDefault();
          void resolveAgentPermission(permissionPrompt.id, false, 'Consentimento fechado pelo usuário.');
        }
        closeCommandBar();
        setIsSettingsModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openSettings, toggleSidebar, permissionPrompt, sitePermissionPrompts, resolveSitePermissionPrompt, resolveAgentPermission, closeCommandBar]);

  useEffect(() => {
    const handleOpenSettings = () => openSettings('tab-ai-models');
    const handleToggleSidebar = () => toggleSidebar();
    window.addEventListener('browser:open-settings', handleOpenSettings);
    window.addEventListener('browser:toggle-sidebar', handleToggleSidebar);
    return () => {
      window.removeEventListener('browser:open-settings', handleOpenSettings);
      window.removeEventListener('browser:toggle-sidebar', handleToggleSidebar);
    };
  }, [openSettings, toggleSidebar]);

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
      logUiError('[Profiles] Erro ao carregar perfis', err, 'warn');
    }
  }, []);

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  const handleSwitchProfile = async (profileId: string) => {
    if (profileId === currentProfile?.id) return;
    try {
      const result = await window.electronBrowser?.switchProfile?.(profileId);
      if (!result?.success) showToast(result?.message || result?.error || 'Não foi possível trocar de perfil.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Não foi possível trocar de perfil.');
    }
  };

  // Load Tab List & listeners
  useEffect(() => {
    if (!window.electronBrowser) return;

    const receivedTranscript = (messages: ChatMessage[]) => {
      const confirm = window.electronBrowser?.confirmRecoveredTaskDelivery;
      if (confirm) void confirmTranscriptDelivery(messages, confirm).catch(() => {
        // A renderer/network error cannot advance the native task.
      });
    };
    let receivedMessages = false;
    const unsubMsgs = window.electronBrowser.onTabMessagesUpdated?.((data: any) => {
      const { tabId, groups } = chatSelection.current;
      const group = tabId && groups.get(tabId);
      if (groups.has(data?.tabId) && Array.isArray(data.messages)) receivedTranscript(data.messages);
      if (tabId && (data?.tabId === tabId || (group && groups.get(data?.tabId) === group))) {
        if (Array.isArray(data.messages)) {
          receivedMessages = true;
          setMessages(data.messages);
        }
      }
    });
    let receivedList = false;
    const applyList = (data: { tabs: Tab[]; activeTabId: string | null; activeMessages?: ChatMessage[] }) => {
      const prior = chatSelection.current;
      const groups = new Map(data.tabs.map(tab => [tab.id, tab.groupId]));
      if (prior.tabId !== data.activeTabId || (prior.tabId && prior.groups.get(prior.tabId) !== groups.get(prior.tabId))) setMessages([]);
      chatSelection.current = { tabId: data.activeTabId, groups };
      setTabs(data.tabs);
      setActiveTabId(data.activeTabId);
      if (data.activeMessages || !data.activeTabId) setMessages(data.activeMessages ?? []);
      if (data.activeTabId && groups.has(data.activeTabId) && data.activeMessages) receivedTranscript(data.activeMessages);
    };
    window.electronBrowser.getTabList().then(res => {
      if (!receivedList) applyList(res);
      else if (!receivedMessages && res.activeMessages && res.activeTabId === chatSelection.current.tabId &&
        res.tabs.find(tab => tab.id === res.activeTabId)?.groupId === chatSelection.current.groups.get(res.activeTabId ?? '')) setMessages(res.activeMessages);
    }).catch(() => {});
    const unsubTabs = window.electronBrowser.onTabsUpdated(data => {
      receivedList = true;
      applyList(data);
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
    const unsubMedia = window.electronBrowser.onTabMediaState?.((data) => {
      setTabs((prev) => prev.map((t) => (t.id === data.tabId ? { ...t, audible: data.audible, muted: data.muted } : t)));
    });

    return () => {
      unsubMsgs?.();
      unsubTabs?.();
      unsubTab?.();
      unsubSnap?.();
      unsubLoad?.();
      unsubMedia?.();
    };
  }, []);

  // Status owns one subscription for the renderer lifetime. Message routing and
  // panel resizing must not repeatedly query hydration or retire this listener.
  useEffect(() => {
    const api = window.electronBrowser;
    if (!api) return;
    const unsubAgent = observeAgentStatus({ subscribe: callback => api.onAgentStatus?.(callback), read: () => api.getAgentStatus() }, (data: any) => {
      setInteractionWait(current => reduceInteractionWait(current, data));
      setAgentActivity(current => reduceAgentActivity(current, data));
      if (data.busy === false) {
        setAgentBusy(false); setLastAgentAction(null); setLastThinking(null); setConnectionStatus('open'); return;
      }
      if (data.busy === true && parseInteractionWaitProgress(data.progress)) {
        setLastAgentAction(null);
        setLastThinking(null);
      }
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

    return unsubAgent;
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

    const unsubCdp = api.onCdpStatus?.(() => {
      setConnectionStatus('open');
    });

    const unsubPermissionRequest = api.onPermissionRequest?.((request: AgentPermissionRequest) => {
      if (request && typeof request.id === 'string' && typeof request.expiresAt === 'number') {
        setPermissionPrompt(request);
        setIsAgentPanelOpen(true);
        syncLayout(true, agentPanelWidth);
        api.setChatOpen?.(true).catch(() => {});
      }
    });
    const unsubPermissionSettled = api.onPermissionSettled?.((settled: import('../agents/agent_permissions').ConsentSettlement) => {
      if (!settled.approved) showToast(`${settled.reason || 'A ação foi recusada ou cancelada.'} O agente não a executou.`);
      setPermissionPrompt((current) => {
        if (current?.id !== settled.requestId) return current;
        return null;
      });
    });
    const unsubSitePermissionRequest = api.onSitePermissionPrompt?.((request: SitePermissionPromptData) => {
      if (!request || typeof request.requestId !== 'string' || typeof request.origin !== 'string' ||
          typeof request.capability !== 'string' || typeof request.description !== 'string') return;
      setSitePermissionPrompts((current) => current.some((prompt) => prompt.requestId === request.requestId)
        ? current
        : [...current, request]);
    });
    const unsubSitePermissionDismissed = api.onSitePermissionPromptDismissed?.((event: { requestId: string }) => {
      if (typeof event?.requestId !== 'string') return;
      setSitePermissionPrompts((current) => current.filter((prompt) => prompt.requestId !== event.requestId));
    });
    const unsubStreamRevoked = api.onSitePermissionStreamRevoked?.((event: { origin: string; capability: string }) => {
      const capability = event.capability === 'camera' ? 'da câmera' : 'do microfone';
      showToast(`A permissão ${capability} foi revogada em ${event.origin}; a página foi recarregada para interromper o stream.`);
    });

    return () => {
      unsubCdp?.();

      unsubPermissionRequest?.();
      unsubPermissionSettled?.();
      unsubSitePermissionRequest?.();
      unsubSitePermissionDismissed?.();
      unsubStreamRevoked?.();
    };
  }, [activeTabId, agentPanelWidth, showToast, syncLayout]);

  // Sync Overlay States with Main process
  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('settings-modal', isSettingsModalOpen);
    }
    return () => { void window.electronBrowser?.setOverlayState?.('settings-modal', false); };
  }, [isSettingsModalOpen, agentBusy]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      void window.electronBrowser.setOverlayState('command-bar', isCommandBarOpen);
    }
    return () => { void window.electronBrowser?.setOverlayState?.('command-bar', false); };
  }, [isCommandBarOpen, agentBusy]);

  // Handle Tab clicks
  const handleTabClick = (tabId: string) => {
    if (window.electronBrowser?.switchTab) {
      window.electronBrowser.switchTab(tabId).catch(error => logUiError('[Tabs] Switch failed', error));
    }
  };

  const handleTabClose = (tabId: string) => {
    if (window.electronBrowser?.closeTab) {
      window.electronBrowser.closeTab(tabId).catch(error => logUiError('[Tabs] Close failed', error));
    }
  };

  const handleNewTab = () => {
    if (window.electronBrowser?.createTab) {
      void window.electronBrowser.createTab().then((result) => {
        if (!result.success) showToast('Não foi possível criar a nova aba.');
      }).catch((error) => {
        logUiError('Failed to create tab', error);
        showToast('Não foi possível criar a nova aba.');
      });
    }
  };

  const handleOpenPrivateWindow = () => {
    void window.electronBrowser?.openPrivateWindow?.().then((result: any) => {
      if (!result?.success) showToast('Não foi possível abrir a janela privada.');
    }).catch((error: unknown) => {
        logUiError('Failed to open private window', error);
      showToast('Não foi possível abrir a janela privada.');
    });
  };

  const handleReorderTabs = (orderedTabIds: string[]) => {
    if (window.electronBrowser?.reorderTabs) {
      window.electronBrowser.reorderTabs(orderedTabIds).catch(error => logUiError('[Tabs] Reorder failed', error));
    }
  };

  const handleDuplicateTab = (tabId: string) => {
    void window.electronBrowser?.duplicateTab?.(tabId).catch((error) => showToast(`Não foi possível duplicar a aba: ${String(error)}`));
  };

  const handlePinTab = (tabId: string, pinned: boolean) => {
    void window.electronBrowser?.pinTab?.(tabId, pinned).then((result) => {
      if (result && !result.success) showToast('Não foi possível alterar a fixação da aba.');
    });
  };

  const handleMuteTab = (tabId: string, muted: boolean) => {
    void window.electronBrowser?.muteTab?.(tabId, muted).then((result) => {
      if (result && !result.success) showToast('Não foi possível alterar o áudio da aba.');
    });
  };

  const handleMoveTabToGroup = (tabId: string, groupId: string | null) => {
    void window.electronBrowser?.moveTabToGroup?.(tabId, groupId).then((result) => {
      if (result && !result.success) showToast(result.error || 'Não foi possível mover a aba para o grupo.');
    });
  };

  const handleOpenWindow = (tabId: string) => {
    void window.electronBrowser?.openTabInNewWindow?.(tabId).then((result) => {
      if (result && !result.success) showToast(result.error || 'Não foi possível abrir a aba em uma nova janela.');
    });
  };

  const handleCloseOthers = (tabId: string) => {
    void window.electronBrowser?.closeOtherTabs?.(tabId).then((result) => {
      if (result && !result.success) showToast(result.error || 'Não foi possível fechar as outras abas.');
    });
  };

  const handleCloseRight = (tabId: string) => {
    void window.electronBrowser?.closeTabsToRight?.(tabId).then((result) => {
      if (result && !result.success) showToast(result.error || 'Não foi possível fechar as abas à direita.');
    });
  };

  const handleCloseSelected = (tabIds: string[]) => {
    void window.electronBrowser?.closeTabs?.({ tabIds }).then((result) => {
      if (result && !result.success) showToast(result.error || 'Não foi possível fechar as abas selecionadas.');
    });
  };

  const handleSaveTabs = (tabIds: string[]) => {
    if (typeof window.confirm === 'function' && !window.confirm(`Salvar ${tabIds.length} aba(s) em uma nova pasta de favoritos?`)) return;
    const selectedTabs = tabs.filter((tab) => tabIds.includes(tab.id)).map((tab) => ({
      id: tab.id,
      url: tab.url,
      title: tab.title,
      favicon: tab.favicon,
      private: tab.url.startsWith('private:') || tab.url.startsWith('oyvyo://'),
    }));
    void window.electronBrowser?.saveTabsAsBookmarks?.({ tabIds, tabs: selectedTabs, folderTitle: 'Abas salvas' }).then((result) => {
      if (!result?.success) showToast(result?.error || 'Não foi possível salvar as abas.');
      else showToast(`${result.omitted ? result.omitted + ' aba(s) omitida(s); ' : ''}${tabIds.length - (result.omitted ?? 0)} aba(s) salvas nos favoritos.`);
    });
  };

  const handleSendMessage = async (input: ChatInput) => {
    if (!activeTabId) return false;
    const alreadyBusy = agentBusy;
    const sendingTab = activeTabId;
    const sendingGroup = chatSelection.current.groups.get(sendingTab);
    const stillInChat = () => {
      const current = chatSelection.current;
      return current.tabId && (sendingGroup ? current.groups.get(current.tabId) === sendingGroup :
        current.tabId === sendingTab && !current.groups.get(sendingTab));
    };

    if (!alreadyBusy) setAgentBusy(true);
    setConnectionStatus('open');
    window.electronBrowser?.setChatOpen?.(true).catch(() => {});

    if (window.electronBrowser?.sendChat) {
      let queuedSteering = false;
      try {
        const res = await window.electronBrowser.sendChat(input);
        queuedSteering = Boolean(res?.queued);
        if (res && !res.success && res.error && stillInChat()) {
          setMessages((prev) => [
            ...prev,
            { id: `system-${Date.now()}`, role: 'assistant', content: res.error ?? 'Erro ao processar mensagem.', text: res.error ?? 'Erro ao processar mensagem.' },
          ]);
        }
        return res?.success === true;
      } catch (err) {
        if (stillInChat()) setMessages((prev) => [
          ...prev,
          { id: `system-${Date.now()}`, role: 'assistant', content: `Erro ao enviar: ${String(err)}`, text: `Erro ao enviar: ${String(err)}` },
        ]);
        return false;
      } finally {
        if (!queuedSteering && !alreadyBusy) setAgentBusy(false);
      }
    } else {
      setAgentBusy(false);
      return false;
    }
  };

  const createFromCommand = async (url = 'oyvyo://newtab') => {
    if (commandPendingRef.current) return;
    const create = window.electronBrowser?.createTab;
    if (!create) {
      setCommandError(commandText('command.unavailable'));
      return;
    }
    commandPendingRef.current = true;
    setCommandPending(true);
    setCommandError(null);
    try {
      const requestId = globalThis.crypto?.randomUUID?.() ?? `command-${Date.now()}-${Math.random()}`;
      const result = await create(url, { activation: 'foreground', requestId });
      if (!result?.success) {
        setCommandError(commandText('command.createFailed'));
        return;
      }
      closeCommandBar();
    } catch {
      setCommandError(commandText('command.createFailed'));
    } finally {
      commandPendingRef.current = false;
      setCommandPending(false);
      if (isCommandBarOpen) requestAnimationFrame(() => commandInputRef.current?.focus());
    }
  };

  const runCommandAction = (action: CommandActionId) => {
    if (commandPendingRef.current) return;
    if (action === 'new-tab') {
      void createFromCommand();
    } else if (action === 'agent-panel') {
      toggleAgentPanel();
      closeCommandBar(false);
    } else {
      openSettings('tab-ai-models');
      closeCommandBar(false);
    }
  };

  const submitCommand = () => {
    if (commandPendingRef.current) return;
    if (selectedCommandAction && matchingActions.includes(selectedCommandAction)) {
      runCommandAction(selectedCommandAction);
      return;
    }
    const input = resolveCommandInput(commandSearchQuery);
    if (input.kind === 'blocked') {
      setCommandError(commandText('command.invalidUrl'));
    } else if (input.kind === 'blank' || input.kind === 'url') {
      void createFromCommand(input.kind === 'url' ? input.url : undefined);
    } else if (!activeTabId) {
      setCommandError(commandText('command.noTab'));
    } else {
      setIsAgentPanelOpen(true);
      syncLayout(true, agentPanelWidth);
      void window.electronBrowser?.setChatOpen?.(true).catch(() => {});
      void handleSendMessage(input.text);
      closeCommandBar(false);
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
          className={`sidebar ${isSidebarCollapsed ? 'collapsed' : ''} ${isDraggingLeftSidebar ? 'resizing' : ''}`}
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

          {isPrivateWindow && (
            <div className="private-window-indicator" data-testid="private-window-indicator" role="status">
              <span aria-hidden="true">◉</span>
              <span>{commandText('privacy.privateWindow')}</span>
            </div>
          )}

          {/* Command Bar Pill (⌘T) */}
          <button type="button" className="command-pill" onClick={openCommandBar} aria-label={commandText('command.open')}>
            <Icon name="sparkles" size={13} />
            <span>{commandText('command.pill')}</span>
            <kbd>{isMac ? '⌘T' : 'Ctrl+T'}</kbd>
          </button>

          <TabBar
            tabs={tabs}
            activeTabId={activeTabId}
            onTabClick={handleTabClick}
            onTabClose={handleTabClose}
            onNewTab={handleNewTab}
            onOpenPrivateWindow={handleOpenPrivateWindow}
            onReorderTabs={handleReorderTabs}
            onDuplicateTab={handleDuplicateTab}
            onPinTab={handlePinTab}
            onMuteTab={handleMuteTab}
            onCloseOthers={handleCloseOthers}
            onCloseRight={handleCloseRight}
            onCloseSelected={handleCloseSelected}
            onSaveTabs={handleSaveTabs}
            onCreateGroup={async tab => {
              const group = await window.electronBrowser?.createTabGroup?.({ name: (tab.title.trim() || 'Grupo').slice(0, 64), color: 'blue' });
              if (group?.success && group.groupId) handleMoveTabToGroup(tab.id, group.groupId);
              else showToast(group?.error || 'Não foi possível criar o grupo.');
            }}
            onMoveTabToGroup={handleMoveTabToGroup}
            onOpenWindow={handleOpenWindow}
          />

          <div className="sidebar-footer">
            <button type="button" className="user-profile-badge" popoverTarget="profile-picker"
              aria-label={`Selecionar perfil: ${currentProfile?.name || 'Oyvyo'}`} onClick={() => void loadProfiles()}>
              <span className="avatar-circle" aria-hidden="true">{currentProfile?.name.charAt(0).toUpperCase() || 'O'}</span>
              <span className="profile-name">{currentProfile?.name || 'Oyvyo'}</span>
            </button>
            <div id="profile-picker" className="profile-picker" popover="auto" aria-label="Perfis disponíveis"
              onToggle={event => {
                const open = event.currentTarget.matches(':popover-open');
                void window.electronBrowser?.setOverlayState?.('profile-picker', open);
              }}>
              {profiles.filter(profile => profile.status === 'active').map(profile => (
                <button key={profile.id} type="button" aria-current={profile.id === currentProfile?.id}
                  popoverTarget="profile-picker" popoverTargetAction="hide" onClick={() => void handleSwitchProfile(profile.id)}>
                  <span className="profile-name">{profile.name}</span>
                  {profile.id === currentProfile?.id && <span aria-hidden="true">✓</span>}
                </button>
              ))}
              <button type="button" popoverTarget="profile-picker" popoverTargetAction="hide"
                onClick={() => openSettings('tab-profiles-spaces')}>Gerenciar perfis</button>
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
            onPointerDown={handleLeftSidebarResizeStart}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                setSidebarWidth(Math.min(Math.max(e.clientX, 180), 480));
              }
            }}
            onLostPointerCapture={() => setIsDraggingLeftSidebar(false)}
            aria-label="Arraste para redimensionar a barra lateral"
          />
        )}

        {/* ========================================================= */}
        {/* 2. CENTER FLOATING BROWSER CANVAS                         */}
        {/* ========================================================= */}
        <main className="browser-canvas">
          <NativeBrowserView
            isLocked={false}
            agentBusy={agentBusy}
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
            onPointerDown={handleAgentPanelResizeStart}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                const width = Math.min(Math.max(window.innerWidth - e.clientX, 260), 650);
                setAgentPanelWidth(width);
                syncLayout(true, width);
              }
            }}
            onLostPointerCapture={() => setIsDraggingAgentPanel(false)}
            aria-label="Arraste para redimensionar o painel do agente Oyvyo"
          />
        )}

        {/* ========================================================= */}
        {/* 3. RIGHT OYVYO AGENT COPILOT PANEL                        */}
        {/* ========================================================= */}
        <aside
          className={`agent-sidebar ${isAgentPanelOpen ? '' : 'hidden'} ${isDraggingAgentPanel ? 'resizing' : ''}`}
          style={{ width: isAgentPanelOpen ? agentPanelWidth : 0 }}
        >
          {isAgentPanelOpen && (
            <ChatPanel
              profileKey={currentProfile?`${currentProfile.id}:${currentProfile.partition}`:null}
              conversationKey={activeTabId ? chatSelection.current.groups.get(activeTabId) ?? activeTabId : undefined}
              messages={messages}
              onSendMessage={handleSendMessage}
              onAbortAgent={handleAbortAgent}
              connectionStatus={connectionStatus}
              agentBusy={agentBusy}
              interactionWaitReason={interactionWait?.reason}
              lastAction={lastAgentAction}
              activity={agentActivity}
              lastThinking={lastThinking}
              thinkingOpen={isThinkingOpen}
              onToggleThinking={() => setIsThinkingOpen((prev) => !prev)}
              permissionRequest={permissionPrompt}
              onPermissionDecision={(requestId, approved) => void resolveAgentPermission(
                requestId,
                approved,
                approved ? undefined : 'Ação recusada pelo usuário.',
              )}
              currentModel={{
                provider: settings.provider,
                endpoint: settings.provider === 'ollama' ? settings.ollamaUrl : undefined,
                model: settings.models.controller,
              }}
            />
          )}
        </aside>

        {/* ========================================================= */}
        {/* 4. MODALS & DIALOGS                                       */}
        {/* ========================================================= */}

        {/* Arc Command Bar (⌘T) */}
        {isCommandBarOpen && <div
          className="command-modal-overlay active"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeCommandBar();
          }}
        >
          <div className="command-dialog" role="dialog" aria-modal="true" aria-label={commandText('command.open')}>
            <div className="command-search-head">
              <Icon name="sparkles" size={18} />
              <input
                ref={commandInputRef}
                type="text"
                value={commandSearchQuery}
                placeholder={commandText('command.placeholder')}
                aria-label={commandText('command.placeholder')}
                onChange={(e) => {
                  setCommandSearchQuery(e.target.value);
                  setSelectedCommandAction(null);
                  setCommandError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (matchingActions.length) {
                      const current = selectedCommandAction ? matchingActions.indexOf(selectedCommandAction) : -1;
                      const next = e.key === 'ArrowDown'
                        ? (current + 1) % matchingActions.length
                        : (current < 0 ? matchingActions.length - 1 : current - 1 + matchingActions.length) % matchingActions.length;
                      setSelectedCommandAction(matchingActions[next]);
                    }
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    submitCommand();
                  }
                }}
                disabled={commandPending}
              />
              <kbd>{commandText('command.escape')}</kbd>
            </div>
            {commandError && <div className="command-error" role="alert">{commandError}</div>}
            <div className="command-results-list">
              {matchingActions.map((action) => (
                <button
                  key={action}
                  type="button"
                  className={`command-row ${selectedCommandAction === action ? 'selected' : ''}`}
                  onClick={() => runCommandAction(action)}
                  disabled={commandPending}
                >
                  <Icon name={action === 'agent-panel' ? 'sparkles' : action === 'settings' ? 'settings' : 'plus'} size={14} />
                  <span>{commandLabels[action]}</span>
                  {action === 'settings' && <kbd>{isMac ? '⌘,' : 'Ctrl+,'}</kbd>}
                </button>
              ))}
            </div>
          </div>
        </div>}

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
                {settingsLoaded ? (
                <SettingsPanel
                  settings={settings}
                  settingsReady={settingsLoaded && isSettingsModalOpen && settingsActiveTab === 'tab-ai-models'}
                  onSettingsChange={handleSettingsChange}
                  settingsError={settingsPersistenceError}
                  onToggleAiControl={(en) => handleSettingsChange({ ...settings, aiControlEnabled: en })}
                  onToggleSimulateHuman={(en) => handleSettingsChange({ ...settings, simulateHuman: en })}
                  activeTab={settingsActiveTab}
                />
                ) : (
                  <div role={settingsLoadFailed ? 'alert' : 'status'}>
                    {translateForLocale(settings.language, settingsLoadFailed ? 'settings.loadFailed' : 'settings.loading')}
                    {settingsLoadFailed && <button type="button" onClick={() => setSettingsLoadAttempt(attempt => attempt + 1)}>{translateForLocale(settings.language, 'settings.retry')}</button>}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Global Resizing Overlay to catch mousemove outside windows */}
        {sitePermissionPrompts[0] && (
          <SitePermissionsPrompt
            prompt={sitePermissionPrompts[0]}
            onResolve={(requestId, decision) => { void resolveSitePermissionPrompt(requestId, decision); }}
          />
        )}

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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import ChatPanel, { ChatMessage } from './ChatPanel';
import SettingsPanel, { SettingsState } from './SettingsPanel';
import NativeBrowserView from './NativeBrowserView';
import Icon from './Icon';
import './styles.css';

const SETTINGS_KEY = 'aether-browser-settings';
const DEFAULT_WS_URL = 'ws://localhost:9424';

const DEFAULT_SETTINGS: SettingsState = {
  ollamaUrl: 'https://api.ollama.cloud/api/generate',
  models: {
    controller: 'llama3.1',
    perception: 'mistral',
    action: 'codellama',
    planning: 'deepseek',
  },
  simulateHuman: true,
  aiControlEnabled: false,
  aiControlConsentAt: undefined,
};

const loadSettings = (): SettingsState => {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      return DEFAULT_SETTINGS;
    }
    const parsed = JSON.parse(raw) as SettingsState;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

export const App: React.FC = () => {
  const [settings, setSettings] = useState<SettingsState>(() => loadSettings());
  const socketRef = useRef<WebSocket | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [mode, setMode] = useState<'USER' | 'AI'>('USER');
  const [lastAction, setLastAction] = useState<string | undefined>();
  const [connectionStatus, setConnectionStatus] = useState<
    'connecting' | 'open' | 'closed' | 'error'
  >('connecting');
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [panelView, setPanelView] = useState<'chat' | 'settings'>('chat');
  const [panelWidth, setPanelWidth] = useState(400); // Default 400px
  const [isResizing, setIsResizing] = useState(false);

  useEffect(() => {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    const ws = new WebSocket(DEFAULT_WS_URL);
    socketRef.current = ws;

    ws.onopen = () => setConnectionStatus('open');
    ws.onclose = () => setConnectionStatus('closed');
    ws.onerror = () => setConnectionStatus('error');
    ws.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data?.toString() ?? '{}');
        if (payload.type === 'status') {
          if (payload.mode === 'AI' || payload.mode === 'USER') {
            setMode(payload.mode);
          }
          if (typeof payload.lastAction === 'string') {
            setLastAction(payload.lastAction);
          }
        } else if (payload.type === 'chat' && typeof payload.text === 'string') {
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-${Date.now()}`,
              role: 'assistant',
              text: payload.text,
            },
          ]);
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn('[UI] Failed to parse socket payload', error);
      }
    };

    return () => {
      ws.close();
    };
  }, []);

  const sendPayload = (payload: unknown) => {
    if (!socketRef.current || socketRef.current.readyState !== WebSocket.OPEN) {
      return;
    }
    socketRef.current.send(JSON.stringify(payload));
  };

  const handleSendMessage = async (text: string) => {
    if (!activeTabId) return;

    const message: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text,
    };
    
    // Add to local state
    setMessages((prev) => [...prev, message]);
    
    // Save to tab
    if (window.electronBrowser) {
      await window.electronBrowser.addTabMessage(activeTabId, message);
    }
    
    // Send to WebSocket
    sendPayload({ type: 'chat', text });
  };

  const handleToggleAiControl = (enabled: boolean) => {
    sendPayload({
      type: 'action',
      command: {
        type: 'toggleMode',
        data: { mode: enabled ? 'AI' : 'USER' },
      },
    });
    sendPayload({
      type: 'status',
      mode: enabled ? 'AI' : 'USER',
      lastAction: enabled ? 'consent:ai-control:on' : 'consent:ai-control:off',
    });
  };

  const handleToggleSimulateHuman = (enabled: boolean) => {
    sendPayload({
      type: 'status',
      mode,
      lastAction: enabled ? 'simulate-human:on' : 'simulate-human:off',
    });
  };

  const statusBanner = useMemo(() => {
    if (!lastAction) {
      return mode === 'AI' ? 'AI mode enabled' : 'User mode';
    }
    return `${mode} • last: ${lastAction}`;
  }, [mode, lastAction]);

  const handleNavigate = (url: string) => {
    sendPayload({
      type: 'action',
      command: {
        type: 'navigate',
        data: { url },
      },
    });
  };

  const togglePanel = () => {
    const newState = !isPanelOpen;
    setIsPanelOpen(newState);
    
    // Update BrowserView layout
    if (window.electronBrowser) {
      window.electronBrowser.updateLayout(newState ? panelWidth : 0);
    }
  };

  const openChat = () => {
    setIsPanelOpen(true);
    setPanelView('chat');
    // Update BrowserView layout
    if (window.electronBrowser) {
      window.electronBrowser.updateLayout(panelWidth);
    }
  };

  const openSettings = () => {
    setIsPanelOpen(true);
    setPanelView('settings');
    // Update BrowserView layout
    if (window.electronBrowser) {
      window.electronBrowser.updateLayout(panelWidth);
    }
  };

  const closePanel = () => {
    setIsPanelOpen(false);
    // Update BrowserView layout (panel width = 0)
    if (window.electronBrowser) {
      window.electronBrowser.updateLayout(0);
    }
  };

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
  }, []);

  // Load messages when active tab changes
  useEffect(() => {
    if (!activeTabId || !window.electronBrowser) return;

    window.electronBrowser.getTabMessages(activeTabId).then(({ messages: tabMessages }) => {
      setMessages(tabMessages);
    });
  }, [activeTabId]);

  // Listen for tab updates to track active tab
  useEffect(() => {
    if (!window.electronBrowser) return;

    const cleanupTabsUpdated = window.electronBrowser.onTabsUpdated(({ activeTabId: newActiveTabId }) => {
      setActiveTabId(newActiveTabId);
    });

    // Listen for tab message updates
    const cleanupMessagesUpdated = window.electronBrowser.onTabMessagesUpdated(({ tabId, messages: updatedMessages }) => {
      if (tabId === activeTabId) {
        setMessages(updatedMessages);
      }
    });

    return () => {
      cleanupTabsUpdated();
      cleanupMessagesUpdated();
    };
  }, [activeTabId]);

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
    setIsResizing(true);
  };

  return (
    <div className="app">
      {/* Browser View */}
      <div 
        className="app__browser"
        style={{
          width: isPanelOpen ? `calc(100% - ${panelWidth}px)` : '100%',
          transition: isResizing ? 'none' : 'width 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      >
        <NativeBrowserView onNavigate={handleNavigate} />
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
          className="app__panel-resize-handle"
          onMouseDown={handleResizeStart}
        />
        <div className="app__panel-header">
          <div className="app__panel-tabs">
            <button
              className={`app__panel-tab ${panelView === 'chat' ? 'app__panel-tab--active' : ''}`}
              onClick={() => setPanelView('chat')}
            >
              <Icon name="profile" size={18} />
              <span>Chat</span>
            </button>
            <button
              className={`app__panel-tab ${panelView === 'settings' ? 'app__panel-tab--active' : ''}`}
              onClick={() => setPanelView('settings')}
            >
              <Icon name="settings" size={18} />
              <span>Settings</span>
            </button>
          </div>
          <button
            className="app__panel-close"
            onClick={togglePanel}
            aria-label="Close panel"
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="app__panel-content">
          {panelView === 'chat' && (
            <ChatPanel
              messages={messages}
              mode={mode}
              onSendMessage={handleSendMessage}
              connectionStatus={connectionStatus}
            />
          )}
          {panelView === 'settings' && (
            <SettingsPanel
              settings={settings}
              onSettingsChange={setSettings}
              onToggleAiControl={handleToggleAiControl}
              onToggleSimulateHuman={handleToggleSimulateHuman}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default App;

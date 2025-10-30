import React, { useEffect, useMemo, useRef, useState } from 'react';
import ChatPanel, { ChatMessage } from './ChatPanel';
import SettingsPanel, { SettingsState } from './SettingsPanel';
import NativeBrowserView from './NativeBrowserView';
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
  const [mode, setMode] = useState<'USER' | 'AI'>('USER');
  const [lastAction, setLastAction] = useState<string | undefined>();
  const [connectionStatus, setConnectionStatus] = useState<
    'connecting' | 'open' | 'closed' | 'error'
  >('connecting');
  const [activeTab, setActiveTab] = useState<'browser' | 'ai' | 'settings'>('browser');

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

  const handleSendMessage = (text: string) => {
    const message: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text,
    };
    setMessages((prev) => [...prev, message]);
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

  return (
    <main className="app">
      <header className={`app__banner app__banner--${mode.toLowerCase()}`}>
        {statusBanner}
      </header>
      <nav className="app__tabs">
        <button
          className={`app__tab ${activeTab === 'browser' ? 'app__tab--active' : ''}`}
          onClick={() => setActiveTab('browser')}
        >
          🌐 Browser
        </button>
        <button
          className={`app__tab ${activeTab === 'ai' ? 'app__tab--active' : ''}`}
          onClick={() => setActiveTab('ai')}
        >
          🤖 AI Assistant
        </button>
        <button
          className={`app__tab ${activeTab === 'settings' ? 'app__tab--active' : ''}`}
          onClick={() => setActiveTab('settings')}
        >
          ⚙️ Settings
        </button>
      </nav>
      <div className="app__content">
        {activeTab === 'browser' && <NativeBrowserView onNavigate={handleNavigate} />}
        {activeTab === 'ai' && (
          <ChatPanel
            messages={messages}
            mode={mode}
            onSendMessage={handleSendMessage}
            connectionStatus={connectionStatus}
          />
        )}
        {activeTab === 'settings' && (
          <SettingsPanel
            settings={settings}
            onSettingsChange={setSettings}
            onToggleAiControl={handleToggleAiControl}
            onToggleSimulateHuman={handleToggleSimulateHuman}
          />
        )}
      </div>
    </main>
  );
};

export default App;

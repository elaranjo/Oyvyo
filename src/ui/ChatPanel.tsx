import React, { useRef, useState, useEffect } from 'react';
import Icon from './Icon';
import WindowControls from './WindowControls';
import { useTranslation } from './i18n';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content?: string;
  text?: string;
  thinking?: string;
  plan?: PlanStep[];
  currentStep?: number;
  mode?: string;
}

export interface PlanStep {
  id: string;
  description: string;
  action: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  successCriteria: string;
  result?: string;
}

export interface ChatPanelProps {
  messages: ChatMessage[];
  onSendMessage: (message: string) => void;
  onAbortAgent?: () => void;
  connectionStatus: 'connecting' | 'open' | 'closed' | 'error';
  agentBusy: boolean;
  lastAction: string | null;
  lastThinking: string | null;
  thinkingOpen: boolean;
  onToggleThinking: () => void;
  permissionRequest?: { id: string; description: string; risk: string } | null;
  onPermissionDecision?: (approved: boolean) => void;
  currentModel?: { provider: string; model: string };
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  onSendMessage,
  onAbortAgent,
  connectionStatus,
  agentBusy,
  lastAction,
  lastThinking,
  thinkingOpen,
  onToggleThinking,
  permissionRequest,
  onPermissionDecision,
  currentModel,
}) => {
  const { t } = useTranslation();
  const [message, setMessage] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [layaState, setLayaState] = useState<string>('unavailable');
  const [layaProgress, setLayaProgress] = useState<{ file?: string; received?: number; total?: number; percent?: number }>({});

  useEffect(() => {
    let active = true;
    let sidecarFailed = false;
    const api = (window as any).electronBrowser;
    const handleSidecarStatus = (status: any) => {
      if (!active) return;
      if (status?.state === 'error') {
        sidecarFailed = true;
        setLayaState('error');
        return;
      }
      if (sidecarFailed && status?.state === 'ready') {
        sidecarFailed = false;
        void api?.prepareLaya?.().then((result: any) => {
          if (active && result?.state) setLayaState(result.state);
        }).catch(() => {
          if (active) setLayaState('error');
        });
      }
    };
    if (api?.getLayaStatus) {
      api.getLayaStatus().then((res: any) => {
        if (active && res?.state) {
          setLayaState(res.state);
          if (res.progress) setLayaProgress(res.progress);
        }
      }).catch(() => {
        if (active) setLayaState('error');
      });
    }

    if (api?.getRustSidecarStatus) {
      api.getRustSidecarStatus().then(handleSidecarStatus).catch(() => {
        if (active) setLayaState('error');
      });
    }
    const unsubscribeSidecar = api?.onRustSidecarStatus?.(handleSidecarStatus);

    const unsub = api?.onLayaProgress?.((event: any) => {
      if (!active) return;
      if (event?.state) {
        setLayaState(event.state);
      }
      if (event?.received !== undefined && event?.total) {
        const percent = Math.min(100, Math.round((event.received / event.total) * 100));
        setLayaProgress({
          file: event.file,
          received: event.received,
          total: event.total,
          percent,
        });
      }
    });

    return () => {
      active = false;
      unsub?.();
      unsubscribeSidecar?.();
    };
  }, []);

  const handleRetryLaya = async () => {
    const api = (window as any).electronBrowser;
    if (api?.prepareLaya) {
      setLayaState('loading');
      try {
        const result = await api.prepareLaya('laya-english');
        setLayaState(result?.state ?? (result?.success ? 'ready' : 'error'));
      } catch {
        setLayaState('error');
      }
    }
  };

  const isLayaReady = layaState === 'ready';

  const adjustTextareaHeight = () => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      const newHeight = Math.min(Math.max(el.scrollHeight, 28), 120);
      el.style.height = `${newHeight}px`;
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setMessage(e.target.value);
    adjustTextareaHeight();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (message.trim() && !agentBusy && isLayaReady) {
        onSendMessage(message);
        setMessage('');
        if (textareaRef.current) {
          textareaRef.current.style.height = 'auto';
        }
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim() && !agentBusy && isLayaReady) {
      onSendMessage(message);
      setMessage('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
  };

  // Find most recent active plan from messages
  const activePlanMessage = [...messages].reverse().find((m) => m.plan && m.plan.length > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', overflow: 'hidden' }}>
      {/* Oyvyo Agent Brand Header */}
      <div className="agent-header">
        <div className="agent-brand">
          <div className="agent-logo-orb">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
            </svg>
          </div>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--fg)' }}>Agente Oyvyo</div>
            <div style={{ fontSize: '10px', color: 'var(--muted)' }}>
              {agentBusy ? (lastAction ? `Executando: ${lastAction}` : 'Processando...') : 'Copiloto Autônomo'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, WebkitAppRegion: 'no-drag' } as any}>
          <div className="agent-status-tag">
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: connectionStatus === 'open' ? 'var(--success)' : 'var(--warn)',
                boxShadow: connectionStatus === 'open' ? '0 0 6px var(--success)' : 'none',
              }}
            />
            <span>{connectionStatus === 'open' ? 'Online' : connectionStatus}</span>
          </div>
          {(!window.electronBrowser?.isMac && (typeof navigator === 'undefined' || navigator.platform.toUpperCase().indexOf('MAC') < 0)) && (
            <WindowControls />
          )}
        </div>
      </div>

      {/* Main Agent Scroll Area */}
      <div className="agent-scroll">
        {/* Laya Engine Preparation / Loading Card */}
        {!isLayaReady && (
          <div className="laya-loading-card">
            <div className="laya-loading-header">
              <div className="laya-loading-icon">
                {layaState === 'error' ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--danger)" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                ) : (
                  <div className="laya-spinner" />
                )}
              </div>
              <div className="laya-loading-info">
                <div className="laya-loading-title">
                  {layaState === 'downloading'
                    ? 'Baixando Motor Laya...'
                    : layaState === 'warming'
                    ? 'Iniciando serviço local...'
                    : layaState === 'verifying'
                    ? 'Verificando Integridade...'
                    : layaState === 'loading'
                    ? 'Carregando Motor Laya...'
                    : layaState === 'error'
                    ? 'Falha ao Preparar Laya'
                    : layaState === 'unavailable'
                    ? 'Laya Indisponível'
                    : 'Preparando Copiloto Laya...'}
                </div>
                <div className="laya-loading-subtitle">
                  {layaState === 'downloading' && layaProgress.total
                    ? `${layaProgress.file || 'Pesos ONNX'}: ${Math.round((layaProgress.received || 0) / 1024 / 1024)} MB / ${Math.round(layaProgress.total / 1024 / 1024)} MB (${layaProgress.percent || 0}%)`
                    : layaState === 'warming'
                    ? 'O navegador continua disponível enquanto o serviço Rust inicia.'
                    : layaState === 'error'
                    ? 'Não foi possível carregar os componentes locais de decisão em tempo real.'
                    : layaState === 'unavailable'
                    ? 'O serviço Laya ainda não está disponível. Tente prepará-lo novamente.'
                    : 'Download em segundo plano em andamento... O agente será desbloqueado quando estiver 100% pronto.'}
                </div>
              </div>
            </div>

            {layaState === 'downloading' && layaProgress.percent !== undefined && (
              <div className="laya-progress-track">
                <div
                  className="laya-progress-fill"
                  style={{ width: `${layaProgress.percent}%` }}
                />
              </div>
            )}

            {(layaState === 'error' || layaState === 'unavailable') && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ alignSelf: 'flex-start', marginTop: 4 }}
                onClick={handleRetryLaya}
              >
                Tentar Novamente
              </button>
            )}
          </div>
        )}

        {/* Decision Gate Card (Permission Interception) */}
        {permissionRequest && (
          <div className="decision-gate-card">
            <div className="gate-header">
              <span className="gate-badge">Decision Gate</span>
              <span style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>
                #{permissionRequest.id ? permissionRequest.id.slice(-6).toUpperCase() : 'AUTH'}
              </span>
            </div>
            <h4>{t('chat.permission.title')}</h4>
            <p>{permissionRequest.description}</p>
            <div className="decision-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onPermissionDecision?.(true)}
              >
                {t('chat.permission.approve')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onPermissionDecision?.(false)}
              >
                {t('chat.permission.reject')}
              </button>
            </div>
          </div>
        )}

        {/* Goals Summary Card (Active plan goals) */}
        {activePlanMessage?.plan && activePlanMessage.plan.length > 0 && (() => {
          const totalGoals = activePlanMessage.plan.length;
          const completedGoals = activePlanMessage.plan.filter((s) => s.status === 'completed').length;
          const isAllCompleted = completedGoals === totalGoals && totalGoals > 0;
          const progressPercent = Math.round((completedGoals / totalGoals) * 100);

          return (
            <div className="task-queue-card goals-summary-card">
              <div className="task-queue-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ color: 'var(--accent)' }}>
                    <circle cx="12" cy="12" r="10" />
                    <circle cx="12" cy="12" r="6" />
                    <circle cx="12" cy="12" r="2" />
                  </svg>
                  <span style={{ fontWeight: 600 }}>{t('chat.goals.title')}</span>
                </div>
                <span
                  style={{
                    fontSize: 11,
                    color: isAllCompleted ? 'var(--success)' : 'var(--accent)',
                    fontWeight: 600,
                    background: isAllCompleted ? 'var(--success-soft)' : 'var(--accent-soft)',
                    padding: '2px 8px',
                    borderRadius: '12px',
                  }}
                >
                  {isAllCompleted
                    ? t('chat.goals.allCompleted')
                    : t('chat.goals.progress', { completed: completedGoals, total: totalGoals })}
                </span>
              </div>

              {/* Progress bar line */}
              <div style={{ width: '100%', height: 3, background: 'rgba(0,0,0,0.06)', borderRadius: 2, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${progressPercent}%`,
                    height: '100%',
                    background: isAllCompleted ? 'var(--success)' : 'var(--accent)',
                    transition: 'width 0.3s ease',
                  }}
                />
              </div>

              <div className="task-steps">
                {activePlanMessage.plan.map((step, idx) => (
                  <div key={step.id || idx} className="task-step">
                    <div
                      className={`step-icon ${
                        step.status === 'completed'
                          ? 'done'
                          : step.status === 'in_progress'
                          ? 'running'
                          : step.status === 'failed'
                          ? 'failed'
                          : 'pending'
                      }`}
                    >
                      {step.status === 'completed' ? (
                        '✓'
                      ) : step.status === 'in_progress' ? (
                        '⟳'
                      ) : step.status === 'failed' ? (
                        '✕'
                      ) : (
                        idx + 1
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: '12px',
                          fontWeight: step.status === 'in_progress' ? 600 : 500,
                          color:
                            step.status === 'in_progress'
                              ? 'var(--accent)'
                              : step.status === 'completed'
                              ? 'var(--fg-2)'
                              : 'var(--fg)',
                          textDecoration: step.status === 'completed' ? 'line-through' : 'none',
                          opacity: step.status === 'completed' ? 0.8 : 1,
                        }}
                      >
                        {step.description}
                      </div>
                      {step.result && step.status === 'completed' && (
                        <div style={{ color: 'var(--success)', fontSize: 11, marginTop: 2, fontWeight: 500 }}>
                          {step.result}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Thought Stream (Reasoning log) */}
        {lastThinking && (
          <div className="thought-stream">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
              <span style={{ fontWeight: 600, fontSize: 10, textTransform: 'uppercase', color: 'var(--muted)' }}>
                Raciocínio Oyvyo
              </span>
              <button
                type="button"
                onClick={onToggleThinking}
                style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', fontSize: 10 }}
              >
                {thinkingOpen ? 'Ocultar' : 'Expandir'}
              </button>
            </div>
            {thinkingOpen && (
              <div style={{ whiteSpace: 'pre-wrap', maxHeight: 160, overflowY: 'auto' }}>
                {lastThinking}
              </div>
            )}
          </div>
        )}

        {/* Chat Message List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
          {messages.map((msg) => {
            const body = msg.text || msg.content || '';
            if (!body && !msg.plan?.length && !msg.thinking) return null;
            const isUser = msg.role === 'user';
            const isSystem = msg.role === 'system';

            return (
              <div
                key={msg.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignSelf: isUser ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  background: isUser
                    ? 'var(--accent)'
                    : isSystem
                    ? 'rgba(239, 68, 68, 0.08)'
                    : 'rgba(255, 255, 255, 0.95)',
                  color: isUser
                    ? '#ffffff'
                    : isSystem
                    ? 'var(--danger, #ef4444)'
                    : 'var(--fg)',
                  padding: '8px 12px',
                  borderRadius: isUser ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
                  border: isUser
                    ? 'none'
                    : isSystem
                    ? '1px solid rgba(239, 68, 68, 0.2)'
                    : '1px solid var(--border)',
                  fontSize: 13,
                  lineHeight: 1.45,
                  wordBreak: 'break-word',
                }}
              >
                <div style={{ whiteSpace: 'pre-wrap' }}>{body}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Docked Agent Input Box */}
      <div className="agent-input-dock">
        <form onSubmit={handleSubmit} className="agent-input-box">
          <textarea
            ref={textareaRef}
            value={message}
            placeholder={
              !isLayaReady
                ? 'Aguarde o carregamento do Laya para interagir com o agente...'
                : 'Instrua o agente Oyvyo sobre esta aba...'
            }
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            rows={1}
            disabled={agentBusy || !isLayaReady}
          />
          {agentBusy ? (
            <button
              type="button"
              className="btn btn-abort btn-icon"
              onClick={onAbortAgent}
              title={t('chat.abort.button')}
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                <rect x="4" y="4" width="16" height="16" rx="2" />
              </svg>
            </button>
          ) : (
            <button
              type="submit"
              className="btn btn-primary btn-icon"
              disabled={!message.trim() || !isLayaReady}
              title={!isLayaReady ? 'Aguarde o motor Laya' : t('chat.send')}
            >
              <Icon name="send" size={12} />
            </button>
          )}
        </form>
        <div className="agent-input-meta">
          <div className="model-selector" title="Modelo de IA ativo">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72Z" />
            </svg>
            <span>{currentModel?.provider ? `${currentModel.provider}: ${currentModel.model}` : 'Oyvyo Core'}</span>
          </div>
          <span>Shift+Enter para nova linha</span>
        </div>
      </div>
    </div>
  );
};

export default ChatPanel;

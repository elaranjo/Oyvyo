import { visibleChatTaskOutcome, type ChatTaskOutcome } from '../agents/chat_outcome';
import { agentActivityLabelKey, type AgentActivity } from './agent_activity';
import type { InteractionWaitProgress } from '../agents/task_contracts';
import { OperationalRecovery } from './OperationalRecovery';
import { RecoveredMessageBody } from './RecoveredMessageBody';
import { TerminalResults } from './TerminalResults';
import React, { useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon';
import WindowControls from './WindowControls';
import { useTranslation } from './i18n';

const permissionRiskLabels = {
  read: 'chat.permission.riskValue.read', reversible: 'chat.permission.riskValue.reversible',
  mutating: 'chat.permission.riskValue.mutating', sensitive: 'chat.permission.riskValue.sensitive',
  unknown: 'chat.permission.riskValue.unknown',
} as const;

export interface ChatMessage {
  taskOutcome?: ChatTaskOutcome;
  recoveredDelivery?: import('../tools/recovered_task_delivery').RecoveredTaskDeliveryReference;
  id: string;
  role: 'user' | 'assistant' | 'system';
  content?: string;
  text?: string;
  thinking?: string;
  plan?: PlanStep[];
  currentStep?: number;
  mode?: string;
  success?: boolean;
}

export interface PlanStep {
  id: string;
  description: string;
  action: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  successCriteria: string;
  result?: string;
}

export interface AgentPermissionRequest {
  id: string;
  command: { type: string; data?: unknown };
  risk: string;
  description: string;
  expiresAt: number;
  taskId?: string;
  actionId?: string;
  pageGeneration?: number;
  currentUrl?: string;
  destinationOrigin?: string;
  transferPurpose?: import('../agents/agent_permissions').AgentTransferPurpose;
  target?: { tagName?: string; role?: string; name?: string; ariaLabel?: string; text?: string };
}

export interface ChatPanelProps {
  profileKey?:string|null;
  messages: ChatMessage[];
  onSendMessage: (message: string) => void;
  onAbortAgent?: () => void;
  connectionStatus: 'connecting' | 'open' | 'closed' | 'error';
  agentBusy: boolean;
  interactionWaitReason?: InteractionWaitProgress['reason'];
  activity?: AgentActivity | null;
  lastAction: string | null;
  lastThinking: string | null;
  thinkingOpen: boolean;
  onToggleThinking: () => void;
  permissionRequest?: AgentPermissionRequest | null;
  onPermissionDecision?: (requestId: string, approved: boolean) => void;
  currentModel?: { provider: string; model: string };
}

export function getActivePlanMessage(messages: ChatMessage[]): ChatMessage | undefined {
  const latestAssistantMessage = [...messages].reverse().find((message) => message.role === 'assistant');
  return latestAssistantMessage?.plan?.length ? latestAssistantMessage : undefined;
}

export function getPlanCompletionState(message: ChatMessage): ChatTaskOutcome | 'in_progress' {
  const outcome = visibleChatTaskOutcome(message);
  if (outcome && outcome !== 'completed') return outcome;
  if (message.success === false) return 'failed';
  if (message.success === true && message.plan?.length && message.plan.every((step) => step.status === 'completed')) {
    return 'completed';
  }
  return 'in_progress';
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  profileKey=null,
  onSendMessage,
  onAbortAgent,
  connectionStatus,
  agentBusy,
  interactionWaitReason,
  lastAction,
  activity,
  lastThinking,
  thinkingOpen,
  onToggleThinking,
  permissionRequest,
  onPermissionDecision,
  currentModel,
}) => {
  const { t, locale } = useTranslation();
  const permissionRisk = permissionRequest && typeof permissionRequest.risk === 'string' && Object.hasOwn(permissionRiskLabels, permissionRequest.risk)
    ? permissionRequest.risk as keyof typeof permissionRiskLabels : 'unknown';
  const [message, setMessage] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  // Follow new replies only while the reader is already near the bottom.
  // This also allows the renderer to acknowledge a visible delivery receipt.
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (scroll && followLatest.current) scroll.scrollTop = scroll.scrollHeight;
  }, [messages]);
  const trackScroll = () => {
    const scroll = scrollRef.current;
    if (scroll) followLatest.current = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight <= 48;
  };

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
      if (message.trim()) {
        followLatest.current = true;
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
    if (message.trim()) {
      followLatest.current = true;
      onSendMessage(message);
      setMessage('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
  };

  // Plans belong to the latest assistant turn. Falling back to an older plan
  // makes a failed/new request display stale goals as if they were completed.
  const activePlanMessage = getActivePlanMessage(messages);
  const activityLabel = t(agentActivityLabelKey({ busy: agentBusy, activity, waiting: Boolean(interactionWaitReason), waitReason: interactionWaitReason, permissionPending: Boolean(permissionRequest), hasAction: Boolean(lastAction) }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', overflow: 'hidden' }}>
      {/* Oyvyo Agent Brand Header */}
      <div className="agent-header">
        <div className="agent-brand">
          <div className="agent-logo-orb">
            <img src="assets/oyvyo-icon.png" alt="" width="26" height="26" style={{ borderRadius: 8 }} />
          </div>
          <div className="agent-brand-text">
            <div className="agent-brand-title" style={{ fontSize: '13px', fontWeight: 600, color: 'var(--fg)' }}>Agente Oyvyo</div>
            <div className="agent-activity-label" role="status" aria-live="polite" title={activityLabel} style={{ fontSize: '10px', color: 'var(--muted)' }}>
              {activityLabel}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, WebkitAppRegion: 'no-drag' } as any}>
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
      <div className="agent-scroll" ref={scrollRef} onScroll={trackScroll}>
        <TerminalResults profileKey={profileKey}/>
        <OperationalRecovery profileKey={profileKey} busy={agentBusy}/>
        {/* Decision Gate Card (Permission Interception) */}
        {permissionRequest && (
          <div className="decision-gate-card" role="alertdialog" aria-labelledby={`permission-title-${permissionRequest.id}`}>
            <div className="gate-header">
              <span className="gate-badge">Decision Gate</span>
              <span style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>
                #{permissionRequest.id ? permissionRequest.id.slice(-6).toUpperCase() : 'AUTH'}
              </span>
            </div>
            <h4 id={`permission-title-${permissionRequest.id}`}>{t('chat.permission.title')}</h4>
            <div className="decision-gate-details">
              <div><span>{t('chat.permission.label.action')}</span><strong>{permissionRequest.command.type === 'nativeTool' ? t(permissionRequest.command.data && typeof permissionRequest.command.data === 'object' && 'tool' in permissionRequest.command.data && permissionRequest.command.data.tool === 'tab_close' ? 'chat.permission.nativeCloseTab' : permissionRequest.command.data && typeof permissionRequest.command.data === 'object' && 'tool' in permissionRequest.command.data && permissionRequest.command.data.tool === 'tab_activate' ? 'chat.permission.nativeActivateTab' : permissionRequest.command.data && typeof permissionRequest.command.data === 'object' && 'tool' in permissionRequest.command.data && permissionRequest.command.data.tool === 'tab_create' ? 'chat.permission.nativeCreateTab' : 'chat.permission.nativeTool') : permissionRequest.command.type}</strong></div>
              <div><span>{t('chat.permission.label.target')}</span><strong>{permissionRequest.target?.ariaLabel || permissionRequest.target?.text || permissionRequest.target?.name || permissionRequest.description}</strong></div>
              {permissionRequest.currentUrl && <div className="decision-gate-page"><span>{t('chat.permission.label.page')}</span><strong>{permissionRequest.currentUrl}</strong></div>}
              {permissionRequest.destinationOrigin && <div className="decision-gate-page"><span>{t('chat.permission.destination')}</span><strong>{permissionRequest.destinationOrigin}</strong></div>}
              {permissionRequest.transferPurpose && <div><span>{t('chat.permission.purpose')}</span><strong>{t(`chat.permission.purpose.${permissionRequest.transferPurpose}`)}</strong></div>}
              <div><span>{t('chat.permission.label.risk')}</span><strong className={`risk-${permissionRisk}`}>{t(permissionRiskLabels[permissionRisk])}</strong></div>
              {permissionRequest.taskId && <div><span>{t('chat.permission.label.task')}</span><strong>{permissionRequest.taskId}</strong></div>}
              {permissionRequest.actionId && <div><span>{t('chat.permission.label.reference')}</span><strong>{t('chat.permission.referenceValue', { actionId: permissionRequest.actionId, generation: permissionRequest.pageGeneration ?? '—' })}</strong></div>}
              <div><span>{t('chat.permission.label.expires')}</span><strong>{new Date(permissionRequest.expiresAt).toLocaleTimeString(locale)}</strong></div>
            </div>
            <div className="decision-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onPermissionDecision?.(permissionRequest.id, true)}
              >
                {t('chat.permission.approve')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onPermissionDecision?.(permissionRequest.id, false)}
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
          const completionState = getPlanCompletionState(activePlanMessage);
          const isAllCompleted = completionState === 'completed';
          const hasFailed = completionState === 'failed';
          const pausedOutcome = completionState === 'suspended' || completionState === 'cancelled' || completionState === 'delivery_pending' ? completionState : undefined;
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
                    color: isAllCompleted ? 'var(--success)' : hasFailed ? 'var(--danger)' : 'var(--accent)',
                    fontWeight: 600,
                    background: isAllCompleted ? 'var(--success-soft)' : hasFailed ? 'var(--danger-soft)' : 'var(--accent-soft)',
                    padding: '2px 8px',
                    borderRadius: '12px',
                  }}
                >
                  {isAllCompleted
                    ? t('chat.goals.allCompleted')
                    : hasFailed
                    ? t('chat.goals.failed')
                    : pausedOutcome ? t(`chat.outcome.${pausedOutcome}`) : t('chat.goals.progress', { completed: completedGoals, total: totalGoals })}
                </span>
              </div>

              {/* Progress bar line */}
              <div style={{ width: '100%', height: 3, background: 'rgba(0,0,0,0.06)', borderRadius: 2, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${progressPercent}%`,
                    height: '100%',
                    background: isAllCompleted ? 'var(--success)' : hasFailed ? 'var(--danger)' : 'var(--accent)',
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
        {lastThinking && !interactionWaitReason && (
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
            const outcome = msg.role === 'assistant' ? visibleChatTaskOutcome(msg) : undefined;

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
                {outcome && <div data-task-outcome={outcome} style={{ fontSize: 11, fontWeight: 600, marginBottom: 4, color: outcome === 'completed' ? 'var(--success)' : outcome === 'failed' ? 'var(--danger)' : 'var(--muted)' }}>{t(`chat.outcome.${outcome}`)}</div>}
                <RecoveredMessageBody messageId={msg.id} body={body} delivery={msg.recoveredDelivery}/>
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
            placeholder={agentBusy ? t('chat.guide.placeholder') : "Instrua o agente Oyvyo sobre esta aba..."}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            rows={1}
          />
          <button
            type="submit"
            className="btn btn-primary btn-icon"
            disabled={!message.trim()}
            title={agentBusy ? t('chat.guide.send') : t('chat.send')}
          >
            <Icon name="send" size={12} />
          </button>
          {agentBusy && (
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

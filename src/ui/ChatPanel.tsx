import { ChatComposer } from './ChatComposer';
import type { ChatInput } from '../security/ipc_contracts';
import { visibleChatTaskOutcome, type ChatTaskOutcome } from '../agents/chat_outcome';
import { agentActivityLabelKey, type AgentActivity } from './agent_activity';
import type { InteractionWaitProgress } from '../agents/task_contracts';
import { OperationalRecovery } from './OperationalRecovery';
import { RecoveredMessageBody } from './RecoveredMessageBody';
import { TerminalResults } from './TerminalResults';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon';
import WindowControls from './WindowControls';
import { useTranslation } from './i18n';

const ChatSurfaceView = React.lazy(() => import('./a2ui/ChatSurfaceView.js'));

class SurfaceFallback extends React.Component<{text:string; children:React.ReactNode}, {failed:boolean}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() { return this.state.failed ? <p>{this.props.text}</p> : this.props.children; }
}

const permissionRiskLabels = {
  read: 'chat.permission.riskValue.read', reversible: 'chat.permission.riskValue.reversible',
  mutating: 'chat.permission.riskValue.mutating', sensitive: 'chat.permission.riskValue.sensitive',
  unknown: 'chat.permission.riskValue.unknown',
} as const;

export interface ChatMessage {
  surface?: import('../agents/chat_surface').ChatSurface;
  taskTurnId?: string;
  entryKind?: 'discovery' | 'question' | 'answer' | 'guidance' | 'decision' | 'review' | 'effect';
  interactionId?: string;
  taskOutcome?: ChatTaskOutcome;
  goal?: { id: string; text: string };
  failureDiagnostic?: import('../agents/task_contracts').AgentFailureDiagnostic;
  recoveredDelivery?: import('../tools/recovered_task_delivery').RecoveredTaskDeliveryReference;
  id: string;
  role: 'user' | 'assistant' | 'system';
  content?: string;
  text?: string;
  thinking?: string;
  progressLog?: import('../agents/task_contracts').AgentProgressSummary[];
  plan?: PlanStep[];
  currentStep?: number;
  mode?: string;
  success?: boolean;
}

export interface PlanStep {
  id: string;
  goalId?: string;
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
  onSendMessage: (message: ChatInput) => void | Promise<boolean | void>;
  conversationKey?: string;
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
  currentModel?: { provider: string; model: string; endpoint?: string };
}

export function getActivePlanMessage(messages: ChatMessage[]): ChatMessage | undefined {
  const latestAssistantMessage = [...messages].reverse().find((message) => message.role === 'assistant');
  return latestAssistantMessage?.plan?.length ? latestAssistantMessage : undefined;
}

export function getPlanCompletionState(message: ChatMessage): ChatTaskOutcome | 'in_progress' {
  const outcome = visibleChatTaskOutcome(message);
  if (outcome) return outcome;
  if (message.success === false) return 'failed';
  if (message.success === true && message.plan?.length && message.plan.every((step) => step.status === 'completed')) {
    return 'completed';
  }
  return 'in_progress';
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  profileKey=null,
  onSendMessage, conversationKey,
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
  const progressText = (entry: NonNullable<ChatMessage['progressLog']>[number]) => {
    const stage = t(`chat.progress.stage.${entry.stage}`);
    const action = entry.action ? t(`chat.progress.action.${entry.action}`) : undefined;
    const result = entry.result ? t(`chat.progress.result.${entry.result}`) : undefined;
    const issue = entry.issue ? t(`chat.progress.issue.${entry.issue}`, entry.retryAttempt && entry.retryLimit ? { attempt: entry.retryAttempt, total: entry.retryLimit } : undefined) : undefined;
    return [stage, action, result, issue].filter(Boolean).join(' — ');
  };
  const permissionRisk = permissionRequest && typeof permissionRequest.risk === 'string' && Object.hasOwn(permissionRiskLabels, permissionRequest.risk)
    ? permissionRequest.risk as keyof typeof permissionRiskLabels : 'unknown';
  const consentCard = useRef<HTMLDivElement>(null);
  const permissionId = permissionRequest?.id;
  useLayoutEffect(() => {
    if (!permissionId || !consentCard.current?.isConnected) return;
    void window.electronBrowser?.acknowledgePermissionPresentation?.(permissionId).catch(() => {});
  }, [permissionId]);
  const [selection, setSelection] = useState<import('../agents/chat_surface').SourceSelection>();
  const currentSelection = selection?.ids.length && messages.some(message => message.surface?.id === selection.surfaceId) ? selection : undefined;
  const [savedTasksOpen, setSavedTasksOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  useEffect(()=>{
    if(!savedTasksOpen)return;
    const closeOnEscape=(event:KeyboardEvent)=>{if(event.key==='Escape')setSavedTasksOpen(false);};
    window.addEventListener('keydown',closeOnEscape);
    return()=>window.removeEventListener('keydown',closeOnEscape);
  },[savedTasksOpen]);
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

  // Plans belong to the latest assistant turn. Falling back to an older plan
  // makes a failed/new request display stale goals as if they were completed.
  const activePlanMessage = getActivePlanMessage(messages);
  const openQuestion = agentBusy ? messages.find(message => message.interactionId)?.interactionId :
    (messages.at(-1)?.surface?.followup ? messages.at(-1)?.surface?.id : undefined);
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
          <button type="button" className="btn" data-testid="open-saved-tasks" onClick={()=>setSavedTasksOpen(true)} title={t('chat.recovery.title')}>
            {t('chat.recovery.openManager')}
          </button>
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


        {/* Goals Summary Card (Active plan goals) */}
        {activePlanMessage?.plan && activePlanMessage.plan.length > 0 && (() => {
          const totalGoals = activePlanMessage.plan.length;
          const completedGoals = activePlanMessage.plan.filter((s) => s.status === 'completed').length;
          const completionState = getPlanCompletionState(activePlanMessage);
          const isAllCompleted = completionState === 'completed';
          const hasFailed = completionState === 'failed';
          const pausedOutcome = completionState === 'waiting' || completionState === 'suspended' || completionState === 'cancelled' || completionState === 'delivery_pending' ? completionState : undefined;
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

              {activePlanMessage.goal?.text ? <div data-testid="agent-requested-goal" style={{ padding: '8px 10px', fontSize: 12, borderBottom: '1px solid var(--border)', lineHeight: 1.4 }}>
                <strong>{t('chat.goals.requestedOutcome')}: </strong>{activePlanMessage.goal.text}
              </div> : null}
              <div style={{ padding: '6px 10px 2px', fontSize: 11, color: 'var(--muted)' }}>{t('chat.goals.steps')}</div>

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
            if (!msg.surface && !body && !msg.plan?.length && !msg.thinking && !msg.progressLog?.length) return null;
            const isUser = msg.role === 'user';
            const isSystem = msg.role === 'system';
            const outcome = msg.role === 'assistant' ? visibleChatTaskOutcome(msg) : undefined;

            return (
              <div
                key={msg.id}
                data-message-role={msg.role}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignSelf: isUser ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  background: isUser
                    ? 'var(--accent)'
                    : isSystem
                    ? 'var(--danger-soft)'
                    : 'var(--modal-bg)',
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
                {!isUser && msg.progressLog?.length ? <div data-testid="agent-progress-log" style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
                  <div aria-live="polite">{progressText(msg.progressLog[msg.progressLog.length - 1])}</div>
                  {msg.progressLog.length > 1 && <details open={outcome === 'suspended' || outcome === 'permission_denied' || outcome === 'failed'}>
                    <summary style={{ cursor: 'pointer' }}>{t('chat.progress.details', { count: msg.progressLog.length })}</summary>
                    <ol style={{ margin: '4px 0', paddingLeft: 18 }}>
                      {msg.progressLog.map((entry, index) => <li key={`${entry.stage}-${entry.issue ?? 'none'}-${index}`}>{progressText(entry)}</li>)}
                    </ol>
                  </details>}
                </div> : null}
                {!isUser && msg.failureDiagnostic ? <details data-testid="agent-failure-diagnostic" style={{ fontSize: 11, marginTop: 6, color: 'var(--muted)' }}>
                  <summary style={{ cursor: 'pointer' }}>{t('chat.failure.details')}</summary>
                  <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 8px', margin: '6px 0 0' }}>
                    <dt>{t('chat.failure.stage')}</dt><dd>{t(`chat.failure.stage.${msg.failureDiagnostic.stage}`)}</dd>
                    <dt>{t('chat.failure.service')}</dt><dd>{msg.failureDiagnostic.service}</dd>
                    <dt>{t('chat.failure.category')}</dt><dd>{t(`chat.failure.category.${msg.failureDiagnostic.category}`)}</dd>
                    <dt>{t('chat.failure.action')}</dt><dd>{t(`chat.failure.action.${msg.failureDiagnostic.actionOutcome}`)}</dd>
                    <dt>{t('chat.failure.attempts')}</dt><dd>{msg.failureDiagnostic.attempts}</dd>
                    <dt>{t('chat.failure.next')}</dt><dd>{t(`chat.failure.next.${msg.failureDiagnostic.nextStep}`)}</dd>
                  </dl>
                </details> : null}
                {msg.surface?.form && <RecoveredMessageBody messageId={msg.id} body={body} delivery={msg.recoveredDelivery}/>}
                {msg.surface && (!msg.surface.review || msg.surface.id === openQuestion) && <SurfaceFallback key={msg.surface.id} text={body === msg.surface.fallback ? '' : msg.surface.fallback}><React.Suspense fallback={<p>{msg.surface.fallback}</p>}>
                  <ChatSurfaceView presentation={msg.surface}
                    labels={{evidence:t('chat.source.evidence'),open:t('chat.source.open'),unknown:t('chat.source.unknown'), revise:t('chat.review.revise'),masked:t('chat.review.masked')}}
                    selected={currentSelection?.surfaceId === msg.surface.id ? currentSelection.ids : []}
                    toggle={id => {
                      const surfaceId = msg.surface!.id;
                      setSelection(previous => {
                        const ids = previous?.surfaceId === surfaceId ? previous.ids : [];
                        return {surfaceId,ids:ids.includes(id) ? ids.filter(value => value !== id) : [...ids,id]};
                      });
                    }} active={Boolean(openQuestion && (msg.surface.id === openQuestion || msg.interactionId === openQuestion))} onAction={action => {
                    const answer = action.name === 'submitForm' ? t('chat.form.submit') : action.name === 'revise' ? t('chat.review.revise') : msg.surface?.answers?.[action.sourceComponentId];
                    if (openQuestion && action.surfaceId === msg.surface?.id && ['answer','revise','submitForm'].includes(action.name) && typeof answer === 'string') {
                      void onSendMessage({text:answer, interactionId:openQuestion, surfaceEvent:{version:'1.0', action}});
                    }
                  }}/>
                </React.Suspense></SurfaceFallback>}
                {!msg.surface?.form && <RecoveredMessageBody messageId={msg.id} body={body} delivery={msg.recoveredDelivery}/>}
              </div>
            );
          })}
        </div>
      </div>

        {/* Decision Gate Card (Permission Interception) */}
        {permissionRequest && (
          <div ref={consentCard} className="decision-gate-card" role="alertdialog" aria-labelledby={`permission-title-${permissionRequest.id}`}>
            <div className="gate-header">
              <span className="gate-badge">Decision Gate</span>
              <span style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>
                #{permissionRequest.id ? permissionRequest.id.slice(-6).toUpperCase() : 'AUTH'}
              </span>
            </div>
            <h4 id={`permission-title-${permissionRequest.id}`}>{t('chat.permission.title')}</h4>
            <p>{t('chat.permission.nextStep')}</p>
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

      {/* Docked Agent Input Box */}
      <div className="agent-input-dock">
        <ChatComposer key={JSON.stringify([profileKey, conversationKey])} modelKey={JSON.stringify([currentModel?.provider, currentModel?.model, currentModel?.endpoint ?? ''])}
          busy={agentBusy} abort={onAbortAgent}
          send={input => {
            followLatest.current = true;
            const pending = agentBusy && messages.find(message => message.interactionId)?.interactionId;
            if (!pending && !currentSelection) return onSendMessage(input);
            return onSendMessage({ ...(typeof input === 'string' ? {text:input} : input),
              ...(pending ? {interactionId:pending} : {}), ...(currentSelection ? {selection:currentSelection} : {}) });
          }}/>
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
      {savedTasksOpen ? <div role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setSavedTasksOpen(false);}} style={{position:'fixed',inset:0,zIndex:10000,display:'flex',justifyContent:'center',alignItems:'center',padding:16,background:'rgba(0,0,0,.62)'}}>
        <section role="dialog" aria-modal="true" aria-labelledby="saved-tasks-title" data-testid="saved-tasks-manager" style={{width:'min(720px,100%)',maxHeight:'min(84vh,900px)',display:'flex',flexDirection:'column',overflow:'hidden',background:'var(--panel)',color:'var(--fg)',border:'1px solid var(--border)',borderRadius:12,boxShadow:'0 24px 80px rgba(0,0,0,.5)'}}>
          <header style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,padding:'14px 18px',borderBottom:'1px solid var(--border)'}}>
            <h2 id="saved-tasks-title" style={{fontSize:16,margin:0}}>{t('chat.recovery.title')}</h2>
            <button type="button" className="btn" autoFocus data-testid="close-saved-tasks" onClick={()=>setSavedTasksOpen(false)}>{t('chat.recovery.closeManager')}</button>
          </header>
          <div style={{overflowY:'auto',padding:18}}>
            <TerminalResults profileKey={profileKey}/>
            <OperationalRecovery profileKey={profileKey} busy={agentBusy}/>
          </div>
        </section>
      </div> : null}
    </div>
  );
};

export default ChatPanel;

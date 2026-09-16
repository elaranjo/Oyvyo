import React, { useRef, useState } from 'react';
import Icon from './Icon';
import TextInput from './TextInput';
import { useTranslation } from './i18n';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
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
}) => {
  const { t } = useTranslation();
  const [message, setMessage] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const adjustTextareaHeight = () => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      const newHeight = Math.min(Math.max(el.scrollHeight, 40), 160);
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
      if (message.trim() && !agentBusy) {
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
    if (message.trim() && !agentBusy) {
      onSendMessage(message);
      setMessage('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
  };

  const statusLabel = agentBusy ? t('chat.status.busy') : t('chat.status.available');
  const statusDetail = lastAction ? ` • ${lastAction}` : '';
  const modeLabel =
    messages.length > 0 && messages[0].mode === 'AI'
      ? t('chat.mode.ai')
      : t('chat.mode.user');
  const connectionLabel = t(
    (`chat.connection.${connectionStatus}`) as
      | 'chat.connection.connecting'
      | 'chat.connection.open'
      | 'chat.connection.closed'
      | 'chat.connection.error',
  );

  return (
    <section className="chat-panel">
      <header className="chat-panel__header">
        <div>
          <h2>{t('chat.title')}</h2>
          <p className="chat-panel__status">
            <span className={`chat-panel__status-indicator chat-panel__status-indicator--${agentBusy ? 'busy' : 'idle'}`} />
            <span className="chat-panel__status-text">{statusLabel}</span>
            {agentBusy && (
              <span className="chat-panel__status-badge">
                <span className="chat-panel__status-pulse" />
                {lastAction || t('chat.status.busy')}
              </span>
            )}
            {!agentBusy && statusDetail}
          </p>
          <p className="chat-panel__meta">
            {t('chat.status.line', { status: connectionLabel, mode: modeLabel })}
          </p>
          {lastThinking && (
            <div className="chat-panel__thinking">
              <button
                type="button"
                className="chat-panel__thinking-toggle"
                onClick={onToggleThinking}
                aria-expanded={thinkingOpen}
              >
                {thinkingOpen ? t('chat.thinking.toggle.hide') : t('chat.thinking.toggle.show')}
              </button>
              {thinkingOpen && (
                <div className="chat-panel__thinking-content" role="region">
                  <pre>{lastThinking}</pre>
                </div>
              )}
            </div>
          )}
        </div>
      </header>
      <div className="chat-panel__messages">
        {messages.map((msg) => (
          <ChatMessageItem key={msg.id} msg={msg} />
        ))}
      </div>
      {permissionRequest && (
        <div className="chat-panel__permission" role="alertdialog">
          <strong>Confirmação necessária</strong>
          <span>{permissionRequest.description} (risco: {permissionRequest.risk})</span>
          <div>
            <button type="button" onClick={() => onPermissionDecision?.(false)}>Rejeitar</button>
            <button type="button" onClick={() => onPermissionDecision?.(true)}>Aprovar</button>
          </div>
        </div>
      )}
      <form className="chat-panel__form" onSubmit={handleSubmit}>
        <div className="chat-panel__input-container">
          <textarea
            ref={textareaRef}
            value={message}
            placeholder={t('chat.input.placeholder')}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            className="chat-panel__textarea"
            rows={1}
          />
          {agentBusy ? (
            <button
              type="button"
              className="chat-panel__abort-button"
              onClick={onAbortAgent}
              title={t('chat.abort.button')}
              aria-label={t('chat.abort.button')}
            >
              <span className="chat-panel__abort-icon" />
              <span>{t('chat.abort.button')}</span>
            </button>
          ) : (
            <button
              type="submit"
              className="chat-panel__send-button"
              disabled={!message.trim()}
              title={t('chat.send')}
              aria-label={t('chat.send')}
            >
              <Icon name="send" size={18} />
            </button>
          )}
        </div>
      </form>
    </section>
  );
};

const ChatMessageItem: React.FC<{ msg: ChatMessage }> = ({ msg }) => {
  const { t } = useTranslation();
  const [showThinking, setShowThinking] = useState(false);
  const [showPlan, setShowPlan] = useState(false);

  const togglePlan = () => {
    setShowPlan(!showPlan);
  };

  return (
    <div className={`chat-panel__message chat-panel__message--${msg.role}`}>
      <div className="chat-panel__message-header">
        {msg.role === 'assistant' ? t('chat.message.assistant') : t('chat.message.user')}
        {msg.role === 'assistant' && msg.thinking && (
          <button
            className="chat-panel__thinking-toggle"
            onClick={() => setShowThinking(!showThinking)}
          >
            {showThinking ? t('chat.message.thinking.hide') : t('chat.message.thinking.show')}
          </button>
        )}
        {msg.role === 'assistant' && msg.plan && msg.plan.length > 0 && (
          <button
            className="chat-panel__plan-toggle"
            onClick={togglePlan}
          >
            {showPlan ? t('chat.message.plan.hide') : t('chat.message.plan.show')}
          </button>
        )}
      </div>
      <div className="chat-panel__message-content">{msg.content}</div>
      {msg.role === 'assistant' && msg.plan && msg.plan.length > 0 && showPlan && (
        <div className="chat-panel__plan">
          <h4>{t('chat.plan.title')}</h4>
          <ol>
            {msg.plan.map((step, index) => (
              <li
                key={step.id}
                className={`plan-step ${msg.currentStep === index + 1 ? 'current-step' : ''} ${step.status}`}
              >
                <strong>{step.description}</strong>
                <div className="step-details">
                  <span className="step-status">
                    {t(
                      `chat.plan.status.${step.status}` as
                        | 'chat.plan.status.pending'
                        | 'chat.plan.status.in_progress'
                        | 'chat.plan.status.completed'
                        | 'chat.plan.status.failed',
                    )}
                  </span>
                  <span className="step-criteria">
                    {t('chat.plan.successCriteria')}: {step.successCriteria}
                  </span>
                  {step.result && (
                    <span className="step-result">{t('chat.plan.result')}: {step.result}</span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
      {msg.role === 'assistant' && msg.thinking && showThinking && (
        <pre className="chat-panel__thinking">{msg.thinking}</pre>
      )}
    </div>
  );
};

export default ChatPanel;

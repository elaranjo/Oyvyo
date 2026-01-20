import React, { useState } from 'react';
import Icon from './Icon';
import TextInput from './TextInput';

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
  connectionStatus: 'connecting' | 'open' | 'closed' | 'error';
  agentBusy: boolean;
  lastAction: string | null;
  lastThinking: string | null;
  thinkingOpen: boolean;
  onToggleThinking: () => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  onSendMessage,
  connectionStatus,
  agentBusy,
  lastAction,
  lastThinking,
  thinkingOpen,
  onToggleThinking,
}) => {
  const [message, setMessage] = useState('');
  const [showThinking, setShowThinking] = useState(false);
  const [showPlan, setShowPlan] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim()) {
      onSendMessage(message);
      setMessage('');
    }
  };

  const togglePlan = () => {
    setShowPlan(!showPlan);
  };

  const statusLabel = agentBusy ? 'Trabalhando' : 'Disponível';
  const statusDetail = lastAction ? ` • ${lastAction}` : '';

  return (
    <section className="chat-panel">
      <header className="chat-panel__header">
        <div>
          <h2>Chat</h2>
          <p className="chat-panel__status">
            <span className={`chat-panel__status-indicator chat-panel__status-indicator--${agentBusy ? 'busy' : 'idle'}`} />
            {statusLabel}
            {statusDetail}
          </p>
          <p className="chat-panel__meta">
            WebSocket: {connectionStatus} • Modo: {messages.length > 0 ? messages[0].mode : 'USER'}
          </p>
          {lastThinking && (
            <div className="chat-panel__thinking">
              <button
                type="button"
                className="chat-panel__thinking-toggle"
                onClick={onToggleThinking}
                aria-expanded={thinkingOpen}
              >
                {thinkingOpen ? 'Ocultar planejamento' : 'Ver planejamento'}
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
          <div
            key={msg.id}
            className={`chat-panel__message chat-panel__message--${msg.role}`}
          >
            <div className="chat-panel__message-header">
              {msg.role === 'assistant' ? 'Assistant' : 'You'}
              {msg.role === 'assistant' && msg.thinking && (
                <button
                  className="chat-panel__thinking-toggle"
                  onClick={() => setShowThinking(!showThinking)}
                >
                  {showThinking ? 'Hide thinking' : 'Show thinking'}
                </button>
              )}
              {msg.role === 'assistant' && msg.plan && msg.plan.length > 0 && (
                <button
                  className="chat-panel__plan-toggle"
                  onClick={togglePlan}
                >
                  {showPlan ? 'Hide plan' : 'Show plan'}
                </button>
              )}
            </div>
            <div className="chat-panel__message-content">{msg.content}</div>
            {msg.role === 'assistant' && msg.plan && msg.plan.length > 0 && showPlan && (
              <div className="chat-panel__plan">
                <h4>Plano de ação</h4>
                <ol>
                  {msg.plan.map((step, index) => (
                    <li key={step.id} className={`plan-step ${msg.currentStep === index ? 'current-step' : ''} ${step.status}`}>
                      <strong>{step.description}</strong>
                      <div className="step-details">
                        <span className="step-status">{step.status}</span>
                        <span className="step-criteria">Critério de sucesso: {step.successCriteria}</span>
                        {step.result && <span className="step-result">Resultado: {step.result}</span>}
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
        ))}
      </div>
      <form className="chat-panel__form" onSubmit={handleSubmit}>
        <TextInput
          value={message}
          placeholder="Describe the goal or action…"
          onChange={(event) => setMessage(event.target.value)}
          className="chat-panel__input"
        />
        <button type="submit" disabled={!message.trim()}>
          <Icon name="send" size={18} />
        </button>
      </form>
    </section>
  );
};

export default ChatPanel;

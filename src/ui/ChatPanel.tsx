import React, { useState } from 'react';
import Icon from './Icon';
import TextInput from './TextInput';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
}

export interface ChatPanelProps {
  messages: ChatMessage[];
  mode: 'USER' | 'AI';
  onSendMessage: (text: string) => void;
  connectionStatus: 'connecting' | 'open' | 'closed' | 'error';
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  mode,
  onSendMessage,
  connectionStatus,
}) => {
  const [draft, setDraft] = useState('');

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) {
      return;
    }
    onSendMessage(text);
    setDraft('');
  };

  return (
    <section className="chat-panel">
      {/* <header className="chat-panel__header">
        <div>
          <h2>Chat</h2>
          <p className="chat-panel__status">
            WebSocket: {connectionStatus} • Mode: {mode}
          </p>
        </div>
      </header> */}
      <div className="chat-panel__messages">
        {messages.length === 0 ? (
          <p className="chat-panel__empty">No messages yet. Start by typing a prompt.</p>
        ) : (
          messages.map((message) => (
            <article key={message.id} className={`message message--${message.role}`}>
              <span className="message__role">{message.role.toUpperCase()}</span>
              <p>{message.text}</p>
            </article>
          ))
        )}
      </div>
      <form className="chat-panel__form" onSubmit={handleSubmit}>
        <TextInput
          value={draft}
          placeholder="Describe the goal or action…"
          onChange={(event) => setDraft(event.target.value)}
          className="chat-panel__input"
        />
        <button type="submit" disabled={!draft.trim()}>
          <Icon name="send" size={18} />
        </button>
      </form>
    </section>
  );
};

export default ChatPanel;

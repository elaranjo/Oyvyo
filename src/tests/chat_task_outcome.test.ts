import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatTaskOutcome, visibleChatTaskOutcome, type ChatTaskOutcome } from '../agents/chat_outcome';
import { ChatPanel, getPlanCompletionState, type ChatMessage } from '../ui/ChatPanel';
import { I18nProvider, type Locale } from '../ui/i18n';
const plan = [{ id: '1', action: 'click', description: 'Inspect', status: 'completed' as const, successCriteria: 'Public receipt' }];
const labels = [
  ['awaiting_clarification', 'Waiting for your answer', 'Aguardando sua resposta'],
  ['awaiting_user', 'Waiting for your guidance', 'Aguardando sua orientação'],
  ['suspended', 'Task suspended', 'Tarefa suspensa'], ['cancelled', 'Task cancelled', 'Tarefa cancelada'],
  ['permission_denied', 'Action declined', 'Ação negada'],
  ['failed', 'Task failed', 'Falha na tarefa'], ['delivery_pending', 'Delivery not yet confirmed', 'Entrega ainda não confirmada'],
  ['completed', 'Task completed', 'Tarefa concluída'],
] as const;
function render(message: ChatMessage, locale: Locale) {
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale, children: React.createElement(ChatPanel, {
    messages: [message], onSendMessage: () => {}, connectionStatus: 'open', agentBusy: false, lastAction: null,
    lastThinking: null, thinkingOpen: false, onToggleThinking: () => {},
  }) }));
}
beforeEach(() => vi.stubGlobal('window', { electronBrowser: { isMac: true } }));
afterEach(() => vi.unstubAllGlobals());
describe('chat task outcome presentation', () => {
  it.each(labels)('renders %s in both locales, without promoting completed steps to completed task', (taskOutcome, en, pt) => {
    const message: ChatMessage = { id: 'a', role: 'assistant', text: 'Public result', success: true, plan, taskOutcome };
    for (const [locale, label] of [['en', en], ['pt-BR', pt]] as const) {
      const html = render(message, locale);
      expect(html).toContain(`data-task-outcome="${taskOutcome}"`);
      expect(html).toContain(label);
      if (taskOutcome !== 'completed') {
        expect(html).not.toContain(locale === 'en' ? 'All goals achieved' : 'Todas as metas atingidas');
        expect(getPlanCompletionState(message)).toBe(taskOutcome);
      }
    }
  });
  it.each(['en', 'pt-BR'] as const)('positive control: a completed delivery renders the actual success label in %s', locale => {
    const html = render({ id: 'a', role: 'assistant', text: 'Public result', success: true, plan, taskOutcome: 'completed' }, locale);
    expect(html).toContain(locale === 'en' ? 'All goals achieved' : 'Todas as metas atingidas');
  });
  it('opens recorded agent steps automatically for suspended or failed tasks', () => {
    const message: ChatMessage = { id: 'suspended', role: 'assistant', text: 'Task could not continue', taskOutcome: 'suspended',
      progressLog: [{ stage: 'planning' }, { stage: 'recovery', issue: 'repeated_action' }] };
    const suspended = render(message, 'pt-BR');
    expect(suspended).toContain('<details open="">');
    expect(suspended).toContain('Etapas (2)');
    expect(suspended).toContain('A ação sugerida já havia sido tentada');

    const completed = render({ ...message, id: 'completed', taskOutcome: 'completed', success: true }, 'pt-BR');
    expect(completed).toContain('<details>');
    expect(completed).not.toContain('<details open="">');
  });
  it('reflects confirmed delivery even if a planning step still has an old status', () => {
    const message: ChatMessage = { id: 'a', role: 'assistant', success: true, taskOutcome: 'completed',
      plan: plan.map(step => ({ ...step, status: 'in_progress' })) };
    expect(getPlanCompletionState(message)).toBe('completed');
  });

  it('keeps recovered delivery pending while its receipt is attached, even with a completed proposal', () => {
    const message = { id: 'a', role: 'assistant' as const, text: 'Answer', success: true, plan, taskOutcome: 'completed' as const,
      recoveredDelivery: { messageId: 'a', token: '0'.repeat(64), textSha256: '1'.repeat(64) } };
    expect(visibleChatTaskOutcome(message)).toBe('delivery_pending');
    expect(getPlanCompletionState(message)).toBe('delivery_pending');
    expect(render(message, 'en')).not.toContain('All goals achieved');
  });
  it('does not fabricate completion metadata for legacy messages or unknown labels', () => {
    expect(visibleChatTaskOutcome({ success: true })).toBeUndefined();
    expect(visibleChatTaskOutcome({ taskOutcome: 'PRIVATE_TARGET' as ChatTaskOutcome, success: true })).toBeUndefined();
    expect(visibleChatTaskOutcome({ taskOutcome: 'completed', success: false })).toBeUndefined();
  });
  it('prioritizes explicit cancellation and suspension, and requires delivery confirmation before completion', () => {
    expect(chatTaskOutcome({ success: true, cancelled: true, authorizationDenied: true, deliveryPending: true })).toBe('cancelled');
    expect(chatTaskOutcome({ success: false, authorizationDenied: true })).toBe('permission_denied');
    expect(chatTaskOutcome({ success: true, suspended: true })).toBe('suspended');
    expect(chatTaskOutcome({ success: true, deliveryPending: true })).toBe('delivery_pending');
    expect(chatTaskOutcome({ success: true, deliveryPending: false })).toBe('completed');
    expect(chatTaskOutcome({ success: false })).toBe('failed');
  });
});

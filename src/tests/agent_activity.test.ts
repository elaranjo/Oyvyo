import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { reduceAgentActivity, type AgentActivity } from '../ui/agent_activity';
import { recoveryQuestionKey } from '../agents/agent_activity';
import { ChatPanel, type ChatPanelProps } from '../ui/ChatPanel';
import { I18nProvider, type Locale } from '../ui/i18n';

function header(activity: AgentActivity | null, locale: Locale = 'en', extra: Partial<ChatPanelProps> = {}) {
  const props: ChatPanelProps = { messages: [], onSendMessage: () => {}, connectionStatus: 'open', agentBusy: true,
    lastAction: 'oldAction SECRET_VALUE', lastThinking: null, thinkingOpen: false, onToggleThinking: () => {}, activity, ...extra };
  const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale, children: React.createElement(ChatPanel, props) }));
  return html.match(/<div\b[^>]*\brole="status"[^>]*>(.*?)<\/div>/s)?.[1];
}
beforeEach(() => vi.stubGlobal('window', { electronBrowser: { isMac: true } }));
afterEach(() => vi.unstubAllGlobals());

describe('agent activity presentation', () => {
  it('asks for issue-specific evidence after bounded recovery, using only closed issue codes', () => {
    expect(recoveryQuestionKey('repeated_action')).toBe('chat.recovery.waiting.question.repeated_action');
    expect(recoveryQuestionKey('effect_not_confirmed')).toBe('chat.recovery.waiting.question.effect_not_confirmed');
    expect(recoveryQuestionKey('effect_uncertain')).toBe('chat.recovery.waiting.question.effect_uncertain');
    expect(recoveryQuestionKey('invalid_model_output')).toBe('chat.recovery.waiting.question.invalid_model_output');
    expect(recoveryQuestionKey('PRIVATE_PROMPT')).toBeUndefined();
  });
  it('replaces an old executing label with the actual verification and recovery phases in both locales', () => {
    const verification = reduceAgentActivity('execution', { busy: true, progress: { type: 'phase', phase: 'verification', round: 2 } });
    expect(header(verification)).toBe('Checking the result…');
    expect(header(verification, 'pt-BR')).toBe('Verificando o resultado…');
    const recovery = reduceAgentActivity(verification, { busy: true, progress: { type: 'phase', phase: 'recovery', round: 2 } });
    expect(header(recovery)).toBe('Reassessing the approach…');
    expect(header(recovery, 'pt-BR')).toBe('Reavaliando a estratégia…');
  });
  it('hydrates only closed activity snapshots and still ignores snapshots after idle', () => {
    for (const activity of ['verification', 'recovery', 'execution', 'assistance', 'suspended', 'complete'] as const) {
      expect(reduceAgentActivity(null, { busy: true, progress: { type: 'activity', activity, raw: 'PRIVATE_TARGET' } })).toBe(activity);
    }
    expect(reduceAgentActivity('planning', { busy: true, progress: { type: 'activity', activity: 'PRIVATE_TARGET' } })).toBe('planning');
    expect(reduceAgentActivity('verification', { busy: false, progress: { type: 'activity', activity: 'complete' } })).toBeNull();
  });
  it('renders and hydrates escalation in both locales, while native interaction remains higher priority', () => {
    const activity = reduceAgentActivity(null, { busy: true, progress: { type: 'activity', activity: 'escalation' } });
    expect(header(activity)).toBe('Consulting another assessor…');
    expect(header(activity, 'pt-BR')).toBe('Consultando outro avaliador…');
    expect(header(activity, 'en', { interactionWaitReason: 'native_input_active' })).toBe('Waiting for your interaction');
  });
  it('never presents the complete phase as verified task success', () => {
    expect(header('complete')).toBe('Finalizing delivery…');
    expect(header('complete', 'pt-BR')).toBe('Finalizando a entrega…');
  });
  it('shows recoverable waiting separately from suspension and exposes only safe progress categories', () => {
    const activity = reduceAgentActivity('recovery', { busy: true, progress: { type: 'waitingForRecovery', issue: 'invalid_model_output', waitFor: 'page_change_or_guidance' } });
    expect(activity).toBe('waiting');
    expect(header(activity)).toBe('Waiting for new evidence…');
    expect(header(activity, 'pt-BR')).toBe('Aguardando nova evidência…');
    const props: ChatPanelProps = { messages: [{ id: 'task', role: 'assistant', text: 'Waiting', taskOutcome: 'waiting', progressLog: [
      { stage: 'recovery', issue: 'invalid_model_output' }, { stage: 'waiting', issue: 'new_evidence_required' },
      { stage: 'execution', action: 'fill', result: 'failed' }, { stage: 'recovery', issue: 'completion_assessment_inconclusive' },
      { stage: 'planning', issue: 'external_model_request' }
    ] }], onSendMessage: () => {}, connectionStatus: 'open', agentBusy: true, lastAction: null, lastThinking: null,
    thinkingOpen: false, onToggleThinking: () => {}, activity };
    const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale: 'en', children: React.createElement(ChatPanel, props) }));
    expect(html).toContain('Waiting for new evidence');
    expect(html).toContain('Steps (5)');
    expect(html).toContain('The model response did not contain a usable action');
    expect(html).toContain('Fill a field');
    expect(html).toContain('The action could not run; diagnosing the page');
    expect(html).toContain('The current evidence did not support a confident completion check');
    expect(html).toContain('Waiting for the configured external model to choose a grounded next step');
    expect(html).not.toContain('PRIVATE_TARGET');
  });
  it.each([
    ['en', 'Checking the result', 'Checking whether the configured model can safely inspect a page image'],
    ['pt-BR', 'Verificando o resultado', 'Verificando se o modelo configurado consegue analisar uma imagem da página com segurança'],
  ] as const)('renders the visual-capability wait in %s', (locale, stage, issue) => {
    const props: ChatPanelProps = { messages: [{ id: 'visual-check', role: 'assistant', text: 'Working', progressLog: [
      { stage: 'verification', issue: 'visual_capability_check' },
    ] }], onSendMessage: () => {}, connectionStatus: 'open', agentBusy: true,
    lastAction: null, lastThinking: null, thinkingOpen: false, onToggleThinking: () => {}, activity: 'verification' };
    const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale, children: React.createElement(ChatPanel, props) }));
    expect(html).toContain(stage);
    expect(html).toContain(issue);
    expect(html).toContain('aria-live="polite"');
  });
  it('prioritizes native interaction and inactive-tab waiting over an old phase or permission', () => {
    expect(header('execution', 'en', { interactionWaitReason: 'native_input_active', permissionRequest: { id: 'a', command: { type: 'click' }, risk: 'mutating', description: 'Confirm', expiresAt: 100 } })).toBe('Waiting for your interaction');
    expect(header('verification', 'pt-BR', { interactionWaitReason: 'task_tab_inactive' })).toBe('Aguardando a aba da tarefa');
  });
  it('distinguishes approval, human assistance and suspension without a success label', () => {
    expect(header('planning', 'en', { permissionRequest: { id: 'a', command: { type: 'click' }, risk: 'mutating', description: 'Confirm', expiresAt: 100 } })).toBe('Waiting for your approval');
    expect(header(reduceAgentActivity('planning', { busy: true, progress: { type: 'waitingForHelp', message: 'Need input' } }))).toBe('Waiting for your help');
    expect(header(reduceAgentActivity('execution', { busy: true, progress: { type: 'suspended' } }), 'pt-BR')).toBe('Tarefa suspensa');
  });
  it('clears activity at busy=false and does not rehydrate it from a late idle phase', () => {
    const idle = reduceAgentActivity('verification', { busy: false, progress: { type: 'phase', phase: 'complete', round: 1 } });
    expect(idle).toBeNull();
    expect(header(idle, 'en', { agentBusy: false })).toBe('Autonomous copilot');
    expect(reduceAgentActivity(idle, { progress: { type: 'phase', phase: 'execution', round: 1 } })).toBeNull();
  });
  it('does not accept unknown phases, malformed rounds, arrays or unrelated events', () => {
    for (const progress of [{ type: 'phase', phase: 'task_succeeded', round: 1 }, { type: 'phase', phase: 'verification', round: -1 }, { type: 'phase', phase: 'planning', round: '2' }, ['phase'], { type: 'unrelated' }]) {
      expect(reduceAgentActivity('recovery', { busy: true, progress })).toBe('recovery');
    }
  });
  it('rechecks after valid wait release and shows no raw previous action in the status', () => {
    const activity = reduceAgentActivity('execution', { busy: true, progress: { type: 'interactionWait', waiting: false, reason: 'native_input_active', taskId: 'task', objectiveRevision: 1, generation: 3 } });
    expect(header(activity)).toBe('Observing the page…');
    expect(header(null)).toBe('Executing an action…');
    expect(header(null)).not.toContain('SECRET_VALUE');
  });
});

describe('localized approval details remain distinct from assistance', () => {
 it.each(['en', 'pt-BR'] as const)('renders the complete approval card in %s without raw risk labels', locale => {
  const props: ChatPanelProps = { messages: [], onSendMessage: () => {}, connectionStatus: 'open', agentBusy: true,
    lastAction: null, lastThinking: null, thinkingOpen: false, onToggleThinking: () => {}, activity: 'assistance',
    permissionRequest: { id: 'permit', command: { type: 'click' }, risk: 'sensitive', description: 'Public form',
      currentUrl: 'https://example.test/', destinationOrigin: 'https://example.test', transferPurpose: 'form_submission',
      taskId: 'task', actionId: 'action', pageGeneration: 7, expiresAt: 1800000000000 } };
  const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale, children: React.createElement(ChatPanel, props) }));
  const details = html.match(/<div class="decision-gate-details">([\s\S]*?)<div class="decision-actions">/)?.[1] ?? '';
  expect(details).toContain(locale === 'en' ? 'Action' : 'Ação');
  expect(details).toContain(locale === 'en' ? 'Target' : 'Alvo');
  expect(details).toContain(locale === 'en' ? 'Sensitive' : 'Sensível');
  expect(details).toContain(locale === 'en' ? 'generation 7' : 'geração 7');
  expect(details).toContain(locale === 'en' ? 'Expires' : 'Expira');
  expect(html).toContain(locale === 'en' ? 'Waiting for your approval' : 'Aguardando sua aprovação');
  expect(html).not.toContain('Task completed');
 });
});

it.each(['PRIVATE_RISK_MARKER', null, [], { toString: 'PRIVATE_RISK_MARKER' }].map(value => [value] as [unknown]))('keeps malformed or unknown risk %j out of the card and CSS class', risk => {
 const props: ChatPanelProps = { messages: [], onSendMessage: () => {}, connectionStatus: 'open', agentBusy: true,
  lastAction: null, lastThinking: null, thinkingOpen: false, onToggleThinking: () => {},
  permissionRequest: { id: 'permit', command: { type: 'click' }, risk: risk as string, description: 'Public form', expiresAt: 1800000000000 } };
 const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale: 'en', children: React.createElement(ChatPanel, props) }));
 expect(html).toContain('Unclassified'); expect(html).toContain('risk-unknown'); expect(html).not.toContain('PRIVATE_RISK_MARKER');
});

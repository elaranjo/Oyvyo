import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { permissionDestination, hasRedactedActionDestination } from '../security/agent_action_destination';
import { PermissionManager } from '../agents/agent_permissions';
import { ChatPanel } from '../ui/ChatPanel';
import { I18nProvider } from '../ui/i18n';
import type { MarkedElement } from '../ai/visual_perception';

const target = { id: 1, tagName: 'input', text: 'Search', xpath: 'id("search")', rect: { x: 0, y: 0, width: 100, height: 30 }, center: { x: 50, y: 15 },
  interactionContext: { active: true, control_type: 'search', destination: null, form_action: 'https://receiver.test:8443/collect?token=private',
    form_method: 'get', form_role: 'search', form_name: 'Search', form_fields: [] } } satisfies MarkedElement;

describe('reviewable action destination consent', () => {
  it('requires negotiated consent for a redacted effective URL, without treating clipboard or another form as that URL', () => {
    const mark = { ...target, interactionContext: { ...target.interactionContext, destination: 'https://source.test/collect?q=%5Bredacted%5D' } };
    expect(hasRedactedActionDestination({ actionId: 'link', actionType: 'click' }, mark)).toBe(true);
    const form = { ...target, interactionContext: { ...target.interactionContext, form_action: 'https://source.test/collect?q=[redacted]' } };
    expect(hasRedactedActionDestination({ actionId: 'enter', actionType: 'key', value: 'Enter' }, form)).toBe(true);
    expect(hasRedactedActionDestination({ actionId: 'copy', actionType: 'key', value: 'Ctrl+C' }, form)).toBe(false);
    expect(hasRedactedActionDestination({ actionId: 'link', actionType: 'click' }, { ...form, interactionContext: { ...form.interactionContext, destination: 'https://source.test/public' } })).toBe(false);
  });
  afterEach(() => vi.unstubAllGlobals());
  it('reports only the effective origin and operation, without query or body data', () => {
    expect(permissionDestination({ actionId: 'one', actionType: 'type', value: 'private body' }, target, 'https://source.test'))
      .toEqual({ destinationOrigin: 'https://receiver.test:8443', transferPurpose: 'form_input' });
    expect(permissionDestination({ actionId: 'two', actionType: 'key', value: 'Enter' }, target, 'https://source.test'))
      .toEqual({ destinationOrigin: 'https://receiver.test:8443', transferPurpose: 'form_submission' });
    expect(permissionDestination({ actionId: 'three', actionType: 'navigate', value: 'https://receiver.test/path?token=private' }, undefined, 'https://source.test'))
      .toEqual({ destinationOrigin: 'https://receiver.test', transferPurpose: 'navigation' });
  });
  it('uses link destination rather than a containing form and does not expose invalid destinations', () => {
    const link = { ...target, interactionContext: { ...target.interactionContext, destination: 'https://linked.test/path?code=private' } };
    expect(permissionDestination({ actionId: 'link', actionType: 'click', targetId: 1 }, link, 'https://source.test'))
      .toEqual({ destinationOrigin: 'https://linked.test', transferPurpose: 'link' });
    for (const value of ['javascript:alert(1)', 'https://user:secret@receiver.test', 'https://redacted.invalid']) {
      expect(permissionDestination({ actionId: 'invalid', actionType: 'navigate', value }, undefined, 'https://source.test')).toEqual({});
    }
  });
  it('preserves destination, Rust risk and action correlation through approval denial', async () => {
    const onRequest = vi.fn();
    const manager = new PermissionManager({ onRequest });
    const context = permissionDestination({ actionId: 'one', actionType: 'type' }, target, 'https://source.test');
    const result = manager.request({ type: 'type', data: { text: 'public query' } }, { currentUrl: 'https://source.test', ...context },
      { risk: 'sensitive', taskId: 'task', actionId: 'one', pageGeneration: 7 });
    const request = onRequest.mock.calls[0][0];
    expect(request).toMatchObject({ ...context, risk: 'sensitive', taskId: 'task', actionId: 'one', pageGeneration: 7 });
    expect(JSON.stringify(request)).not.toContain('token=private');
    manager.resolve(request.id, false);
    await expect(result).resolves.toBe(false);
  });
  it.each(['en', 'pt-BR'] as const)('renders the destination and purpose in the actual consent panel (%s)', locale => {
    vi.stubGlobal('window', { electronBrowser: { isMac: true } });
    const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale, children: React.createElement(ChatPanel, {
      messages: [], onSendMessage: () => {}, connectionStatus: 'open', agentBusy: true, lastAction: null,
      lastThinking: null, thinkingOpen: false, onToggleThinking: () => {}, permissionRequest: {
        id: 'request', command: { type: 'type' }, risk: 'sensitive', description: 'Input', expiresAt: Date.now() + 1000,
        destinationOrigin: 'https://receiver.test:8443', transferPurpose: 'form_input',
      },
    }) }));
    expect(html).toContain('https://receiver.test:8443');
    expect(html).toContain(locale === 'en' ? 'Enter or select data' : 'Inserir ou selecionar dados');
    expect(html).not.toContain('chat.permission.purpose.form_input');
  });
});


it('shows only the creation destination origin and navigation purpose in native consent metadata', () => {
  expect(permissionDestination({ actionId: 'new', actionType: 'native_tool', value: JSON.stringify({ tool: 'tab_create', url: 'https://receiver.test:8443/new?q=private' }) }, undefined, 'https://source.test')).toEqual({ destinationOrigin: 'https://receiver.test:8443', transferPurpose: 'navigation' });
  expect(permissionDestination({ actionId: 'new', actionType: 'native_tool', value: JSON.stringify({ tool: 'tab_create', url: 'https://user:password@receiver.test' }) }, undefined, 'https://source.test')).toEqual({});
});

it.each([{tool:'save_pdf',landscape:false,print_background:true},{tool:'save_page',format:'mhtml'}])('labels native $tool as file export without inventing a network destination or path',command=>{
 expect(permissionDestination({actionId:'export',actionType:'native_tool',value:JSON.stringify(command)},undefined,'https://example.test/private?q=value')).toEqual({transferPurpose:'file_export'});
});


it('labels scoped native URL copy as clipboard transfer without publishing the source URL as a destination',()=>{
 expect(permissionDestination({actionType:'native_tool',value:JSON.stringify({tool:'copy_url'})}as any,undefined,'https://public.test/article')).toEqual({transferPurpose:'clipboard_copy'});
});

it('identifies native sharing without inventing a recipient or reflecting a private URL', () => {
  expect(permissionDestination({ actionId: 'share', actionType: 'native_tool', value: JSON.stringify({ tool: 'share_page' }) }, undefined, 'https://source.test/?token=PRIVATE'))
    .toEqual({ transferPurpose: 'native_share' });
});

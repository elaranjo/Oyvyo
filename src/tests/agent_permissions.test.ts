import { describe, expect, it, vi } from 'vitest';
import {
  classifyCommand,
  evaluatePermission,
  isExplicitlySensitiveElement,
  isSearchOrNavigationElement,
  PermissionManager,
} from '../agents/agent_permissions';
import type { ActionCommand } from '../agents/action_agent';

describe('agent_permissions', () => {
  describe('Semantic Element Detection', () => {
    it('identifies password inputs as sensitive', () => {
      expect(isExplicitlySensitiveElement({ inputType: 'password' })).toBe(true);
      expect(isExplicitlySensitiveElement({ name: 'current-password' })).toBe(true);
      expect(isExplicitlySensitiveElement({ placeholder: 'Digite sua senha' })).toBe(true);
    });

    it('identifies credit card and payment fields as sensitive', () => {
      expect(isExplicitlySensitiveElement({ name: 'creditCard' })).toBe(true);
      expect(isExplicitlySensitiveElement({ placeholder: 'CVV' })).toBe(true);
      expect(isExplicitlySensitiveElement({ ariaLabel: 'Número do cartão' })).toBe(true);
      expect(isExplicitlySensitiveElement({ text: 'Pagar com PIX' })).toBe(true);
    });

    it('identifies postal location fields as sensitive without password input type', () => {
      expect(isExplicitlySensitiveElement({ name: 'postalCode', inputType: 'text' })).toBe(true);
      expect(classifyCommand({ type: 'type', data: { text: 'synthetic-cep' } }, {
        targetElement: { name: 'postalCode', inputType: 'text' },
      })).toBe('sensitive');
    });

    it.each(['emailAddress', 'phoneNumber', 'addressLine1', 'userId', 'passportNumber', 'nationalId', 'medicalRecord', 'dob'])('identifies personal field %s as sensitive without password input type', name => {
      expect(isExplicitlySensitiveElement({ name, inputType: 'text' })).toBe(true);
      expect(classifyCommand({ type: 'type', data: { text: 'synthetic-private-value' } }, {
        targetElement: { name, inputType: 'text' },
      })).toBe('sensitive');
    });

    it('does not infer a consequence from caption verbs alone', () => {
      expect(isExplicitlySensitiveElement({ text: 'Excluir conta permanentemente' })).toBe(false);
      expect(isExplicitlySensitiveElement({ ariaLabel: 'Deletar registro' })).toBe(false);
    });

    it('identifies search and navigation elements', () => {
      expect(isSearchOrNavigationElement({ inputType: 'search' })).toBe(true);
      expect(isSearchOrNavigationElement({ placeholder: 'Buscar no site...' })).toBe(false);
      expect(isSearchOrNavigationElement({ name: 'q' })).toBe(false);
      expect(isSearchOrNavigationElement({ tagName: 'a' })).toBe(true);
      expect(isSearchOrNavigationElement({ role: 'link' })).toBe(true);
      expect(isSearchOrNavigationElement({ role: 'tab' })).toBe(true);
    });
  });

  describe('classifyCommand with Context', () => {
    it('classifies read actions as read', () => {
      const command: ActionCommand = { type: 'scroll', data: { amount: 100 } };
      expect(classifyCommand(command)).toBe('read');
    });

    it('classifies harmless search typing as reversible', () => {
      const command: ActionCommand = { type: 'type', data: { text: 'noticias sobre clima' } };
      const context = {
        targetElement: { placeholder: 'Pesquisar no Google ou digite um URL', inputType: 'text' }
      };
      expect(classifyCommand(command, context)).toBe('reversible');
    });

    it('classifies harmless text inputs as reversible', () => {
      const command: ActionCommand = { type: 'replaceText', data: { text: 'meu feedback' } };
      const context = {
        targetElement: { tagName: 'textarea', name: 'comments' }
      };
      expect(classifyCommand(command, context)).toBe('reversible');
    });

    it('classifies sensitive password input as sensitive', () => {
      const command: ActionCommand = { type: 'type', data: { text: 'minhasenha123' } };
      const context = {
        targetElement: { inputType: 'password', name: 'pwd' }
      };
      expect(classifyCommand(command, context)).toBe('sensitive');
    });

    it('classifies Enter keypress as reversible', () => {
      const command: ActionCommand = { type: 'keyPress', data: { key: 'Enter' } };
      expect(classifyCommand(command)).toBe('reversible');
    });

    it.each([
      [{ type: 'keyPress', data: { key: 'v', modifiers: 2 } } as ActionCommand, 'clipboard_paste' as const],
      [{ type: 'nativeTool', data: { tool: 'save_pdf' } } as ActionCommand, 'file_export' as const],
      [{ type: 'nativeTool', data: { tool: 'share_page' } } as ActionCommand, 'native_share' as const],
    ])('classifies %s by its transfer purpose', (command, transferPurpose) => {
      expect(classifyCommand(command, { transferPurpose })).toBe('sensitive');
      expect(evaluatePermission(command, [], { transferPurpose }).decision).toBe('ask');
    });

    it('keeps requested search submission contextual rather than automatically sensitive', () => {
      const command: ActionCommand = { type: 'keyPress', data: { key: 'Enter' } };
      const context = { transferPurpose: 'form_submission' as const, targetElement: { inputType: 'search' } };
      expect(evaluatePermission(command, [], context)).toMatchObject({ decision: 'allow', risk: 'reversible' });
    });

    it('does not let a search-field exception bypass clipboard-paste consent', () => {
      const command: ActionCommand = { type: 'keyPress', data: { key: 'v', modifiers: 2 } };
      const context = { transferPurpose: 'clipboard_paste' as const, targetElement: { inputType: 'search' } };
      expect(evaluatePermission(command, [], context)).toMatchObject({ decision: 'ask', risk: 'sensitive' });
    });

    it('requires consent for a button with unknown effect', () => {
      const command: ActionCommand = { type: 'click', data: { x: 10, y: 10 } };
      const context = {
        targetElement: { text: 'Excluir Conta', tagName: 'button' }
      };
      expect(classifyCommand(command, context)).toBe('mutating');
    });
  });

  describe('evaluatePermission with Context', () => {
    it('auto-allows search typing without prompt', () => {
      const command: ActionCommand = { type: 'type', data: { text: 'Oyvyo browser' } };
      const context = {
        targetElement: { placeholder: 'Pesquisar...', inputType: 'text' }
      };
      const result = evaluatePermission(command, [], context);
      expect(result.decision).toBe('allow');
    });

    it('auto-allows navigation link clicks', () => {
      const command: ActionCommand = { type: 'click', data: { x: 50, y: 50 } };
      const context = {
        targetElement: { tagName: 'a', text: 'Documentação' }
      };
      const result = evaluatePermission(command, [], context);
      expect(result.decision).toBe('allow');
    });

    it('requires confirmation (ask) for sensitive payments or destructive actions', () => {
      const command: ActionCommand = { type: 'click', data: { x: 50, y: 50 } };
      const context = {
        targetElement: { tagName: 'button', text: 'Finalizar Compra' }
      };
      const result = evaluatePermission(command, [], context);
      expect(result.decision).toBe('ask');
    });

    it('requires confirmation (ask) for password typing', () => {
      const command: ActionCommand = { type: 'type', data: { text: 'segredo' } };
      const context = {
        targetElement: { inputType: 'password' }
      };
      const result = evaluatePermission(command, [], context);
      expect(result.decision).toBe('ask');
    });

    it('respects explicit deny rules before context evaluation', () => {
      const command: ActionCommand = { type: 'click', data: { x: 10, y: 10 } };
      const rules = [{ commandType: 'click' as const, decision: 'deny' as const, reason: 'Cliques bloqueados' }];
      const result = evaluatePermission(command, rules);
      expect(result.decision).toBe('deny');
      expect(result.reason).toBe('Cliques bloqueados');
    });
  });

  describe('PermissionManager', () => {
    it('notifies request handler with context-aware risk', async () => {
      const onRequest = vi.fn();
      const manager = new PermissionManager({ onRequest });
      const command: ActionCommand = { type: 'type', data: { text: 'admin123' } };
      const context = { targetElement: { inputType: 'password' } };

      const promise = manager.request(command, context);
      expect(onRequest).toHaveBeenCalledTimes(1);
      const req = onRequest.mock.calls[0][0];
      expect(req.risk).toBe('sensitive');

      manager.resolve(req.id, true);
      const allowed = await promise;
      expect(allowed).toBe(true);
    });

    it('preserves the Rust risk and correlates consent with task, action, page generation and expiry', async () => {
      const onRequest = vi.fn();
      const manager = new PermissionManager({ onRequest });
      const onSettled = vi.fn();
      manager.setSettledHandler(onSettled);
      const pending = manager.request({ type: 'clickId', data: { id: 10 } }, undefined, {
        risk: 'sensitive', taskId: 'task-1', actionId: 'action-1', pageGeneration: 7,
      });
      const request = onRequest.mock.calls[0][0];
      expect(request).toMatchObject({ risk: 'sensitive', taskId: 'task-1', actionId: 'action-1', pageGeneration: 7 });
      expect(request.expiresAt).toBeGreaterThan(request.createdAt);
      expect(request.currentUrl).toBeUndefined();
      manager.resolve(request.id, true);
      await expect(pending).resolves.toBe(true);
      expect(onSettled).toHaveBeenCalledWith(request.id, { approved: true, outcome: 'approved' });
    });

    it('includes the current URL and visible target in the renderer consent payload', async () => {
      const onRequest = vi.fn();
      const manager = new PermissionManager({ onRequest });
      const pending = manager.request({ type: 'clickId', data: { id: 7 } }, {
        currentUrl: 'https://example.test/checkout',
        targetElement: { role: 'button', ariaLabel: 'Confirm purchase', text: 'Pay now' },
      }, { risk: 'sensitive', taskId: 'task-2', pageGeneration: 4, actionId: 'act-7' });
      const request = onRequest.mock.calls[0][0];
      expect(request).toMatchObject({
        currentUrl: 'https://example.test/checkout',
        target: { role: 'button', ariaLabel: 'Confirm purchase', text: 'Pay now' },
        expiresAt: expect.any(Number),
      });
      manager.resolve(request.id, false);
      await expect(pending).resolves.toBe(false);
    });

    it('keeps one typed decision when a late click races expiry or cancellation', async () => {
      vi.useFakeTimers();
      try {
        const onRequest = vi.fn(), settled = vi.fn();
        const manager = new PermissionManager({ timeoutMs: 100, onRequest });
        manager.setSettledHandler(settled);
        const command = { type: 'clickId', data: { id: 1 } } as const;
        const first = manager.requestDecision(command);
        const expired = onRequest.mock.calls[0][0];
        vi.setSystemTime(expired.expiresAt);
        expect(manager.resolve(expired.id, true)).toBe(false);
        await expect(first).resolves.toMatchObject({ outcome: 'expired', approved: false });
        const second = manager.requestDecision(command);
        manager.cancelAll();
        expect(manager.resolve(onRequest.mock.calls[1][0].id, true)).toBe(false);
        await expect(second).resolves.toMatchObject({ outcome: 'cancelled', approved: false });
        const third = manager.requestDecision(command);
        expect(manager.resolve(onRequest.mock.calls[2][0].id, false)).toBe(true);
        await vi.advanceTimersByTimeAsync(101);
        await expect(third).resolves.toMatchObject({ outcome: 'declined', approved: false });
        expect(settled).toHaveBeenCalledTimes(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it('settles expired requests and notifies the renderer instead of leaving a pending promise', async () => {
      vi.useFakeTimers();
      try {
        const onRequest = vi.fn();
        const onSettled = vi.fn();
        const manager = new PermissionManager({ timeoutMs: 100, onRequest });
        manager.setSettledHandler(onSettled);
        const pending = manager.request({ type: 'clickId', data: { id: 12 } });
        const request = onRequest.mock.calls[0][0];
        await vi.advanceTimersByTimeAsync(100);
        await expect(pending).resolves.toBe(false);
        expect(onSettled).toHaveBeenCalledWith(request.id, { approved: false, outcome: 'expired', reason: 'A autorização expirou.' });
      } finally {
        vi.useRealTimers();
      }
    });

    it('cancels a pending consent when its page observation becomes stale', async () => {
      const onRequest = vi.fn();
      const onSettled = vi.fn();
      const manager = new PermissionManager({ onRequest });
      manager.setSettledHandler(onSettled);
      const controller = new AbortController();
      const pending = manager.request({ type: 'clickId', data: { id: 4 } }, undefined, { signal: controller.signal });
      const request = onRequest.mock.calls[0][0];
      controller.abort('invalidated');
      await expect(pending).resolves.toBe(false);
      expect(onSettled).toHaveBeenCalledWith(request.id, expect.objectContaining({ approved: false, outcome: 'invalidated' }));
      expect(manager.resolve(request.id, true)).toBe(false);
    });
  });
});

describe('navigation permission regressions', () => {
  it.each(['Passagens', 'Passaporte', 'Accommodation', 'Accessibility', 'Compass', 'Payload'])('does not block %s by substring', text => {
    expect(evaluatePermission({ type: 'clickId', data: { id: 10 } }, [], { targetElement: { tagName: 'A', text } }).decision).toBe('allow');
  });
  it('keeps passport fields sensitive while allowing a link label with the same word', () => {
    expect(isExplicitlySensitiveElement({ name: 'passportNumber' })).toBe(true);
    expect(isExplicitlySensitiveElement({ tagName: 'A', role: 'link', text: 'Passaporte' })).toBe(false);
  });
  it('keeps ambiguous targets conservative and honors explicit deny rules', () => {
    const command = { type: 'clickId', data: { id: 10 } } as const;
    expect(evaluatePermission(command, [], { targetElement: { text: 'Passaporte' } }).decision).toBe('ask');
    expect(evaluatePermission(command, [{ commandType: 'clickId', decision: 'deny', reason: 'policy' }],
      { targetElement: { tagName: 'A', text: 'Passaporte' } }).decision).toBe('deny');
    expect(evaluatePermission({ type: 'clickId', data: { id: 10, sensitive: true } }, [],
      { targetElement: { tagName: 'A', text: 'Passaporte' } }).decision).toBe('ask');
  });
  it.each(['current_password', 'creditCard', 'cc_number', 'CVV', 'Pagar com PIX'])('still protects %s', name => {
    expect(isExplicitlySensitiveElement({ name })).toBe(true);
  });
  it('permits ordinary URL navigation without a confirmation deadlock', () => {
    expect(evaluatePermission({ type: 'navigate', data: { url: 'https://example.com' } }).decision).toBe('allow');
  });
  it('fails immediately without a consumer', async () => {
    await expect(new PermissionManager().request({ type: 'toggleMode', data: { mode: 'AI' } })).resolves.toBe(false);
  });
  it('settles and closes a pending prompt on cancellation', async () => {
    const manager = new PermissionManager({ onRequest: vi.fn() });
    const settled = vi.fn(); manager.setSettledHandler(settled);
    const pending = manager.request({ type: 'clickId', data: { id: 1 } });
    manager.cancelAll();
    await expect(pending).resolves.toBe(false);
    expect(settled).toHaveBeenCalledTimes(1);
  });
  it('cancels only permission prompts owned by closing tabs', async () => {
    const requested: Array<{ id: string }> = [];
    const manager = new PermissionManager({ onRequest: (request) => requested.push(request) });
    const first = manager.request({ type: 'clickId', data: { id: 1 } }, { tabId: 'tab-a' });
    const second = manager.request({ type: 'clickId', data: { id: 2 } }, { tabId: 'tab-b' });
    manager.cancelForTabs(['tab-a']);
    await expect(first).resolves.toBe(false);
    expect(manager.resolve(requested[1].id, true)).toBe(true);
    await expect(second).resolves.toBe(true);
  });
});

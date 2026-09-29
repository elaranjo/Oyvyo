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

    it('identifies destructive actions as sensitive', () => {
      expect(isExplicitlySensitiveElement({ text: 'Excluir conta permanentemente' })).toBe(true);
      expect(isExplicitlySensitiveElement({ ariaLabel: 'Deletar registro' })).toBe(true);
    });

    it('identifies search and navigation elements', () => {
      expect(isSearchOrNavigationElement({ inputType: 'search' })).toBe(true);
      expect(isSearchOrNavigationElement({ placeholder: 'Buscar no site...' })).toBe(true);
      expect(isSearchOrNavigationElement({ name: 'q' })).toBe(true);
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

    it('classifies click on sensitive delete button as sensitive', () => {
      const command: ActionCommand = { type: 'click', data: { x: 10, y: 10 } };
      const context = {
        targetElement: { text: 'Excluir Conta', tagName: 'button' }
      };
      expect(classifyCommand(command, context)).toBe('sensitive');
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
  });
});

describe('navigation permission regressions', () => {
  it.each(['Passagens', 'Passaporte', 'Accommodation', 'Accessibility', 'Compass', 'Payload'])('does not block %s by substring', text => {
    expect(evaluatePermission({ type: 'clickId', data: { id: 10 } }, [], { targetElement: { tagName: 'A', text } }).decision).toBe('allow');
  });
  it.each(['current_password', 'creditCard', 'cc_number', 'CVV', 'Pagar com PIX', 'Excluir conta'])('still protects %s', name => {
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
});

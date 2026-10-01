import { describe, expect, it, vi } from 'vitest';
import { ActionAgent } from '../agents/action_agent';
import type { ControlMode } from '../ai/ai_control_mode';
import type { MarkedElement } from '../ai/visual_perception';

function makeMockAIControl(initial: ControlMode = 'USER') {
  let mode: ControlMode = initial;
  return {
    moveMouseRel: vi.fn(),
    click: vi.fn(),
    getMode: vi.fn(() => mode),
    setMode: vi.fn((m: ControlMode) => {
      mode = m;
    }),
  };
}

function makeHumanInteractionMock() {
  return {
    moveMouse: vi.fn(async () => undefined),
    click: vi.fn(async () => undefined),
    typeText: vi.fn(async () => undefined),
    pressEnter: vi.fn(async () => undefined),
    replaceText: vi.fn(async () => true),
    scrollSmooth: vi.fn(async () => undefined),
    hover: vi.fn(async () => undefined),
    selectOption: vi.fn(async () => true),
    pressKey: vi.fn(async () => undefined),
  };
}

describe('ActionAgent', () => {
  it('routes absolute move to humanInteraction', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
    });

    await agent.execute({ type: 'move', data: { x: 30, y: 40 } });

    expect(human.moveMouse).toHaveBeenCalledWith(30, 40);
  });

  it('routes relative move to humanInteraction', async () => {
    const ai = makeMockAIControl('AI');
    const human = makeHumanInteractionMock();
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
    });

    await agent.execute({ type: 'move', data: { dx: 12, dy: 8, relative: true } });

    expect(human.moveMouse).toHaveBeenCalledWith(12, 8);
  });

  it('routes click to humanInteraction via CDP', async () => {
    const ai = makeMockAIControl('AI');
    const human = makeHumanInteractionMock();
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
    });

    await agent.execute({ type: 'click', data: { x: 10, y: 20, button: 'right' } });

    expect(human.moveMouse).toHaveBeenCalledWith(10, 20);
    expect(human.click).toHaveBeenCalledWith(10, 20, 'right');
  });

  it('rejects selector-based clicks in visual mode', async () => {
    const agent = new ActionAgent({
      aiControl: makeMockAIControl('AI') as never,
      humanInteraction: makeHumanInteractionMock() as never,
    });
    await expect(agent.execute({ type: 'click', data: { selector: '#submit', x: 1, y: 1 } })).rejects.toThrow('Selector-based clicking is forbidden');
  });

  it('magnetically snaps manual coordinate click to nearest marked element', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const marked: MarkedElement = {
      id: 5,
      tagName: 'div',
      text: 'Reservar',
      xpath: 'div[5]',
      rect: { x: 650, y: 170, width: 60, height: 40 },
      center: { x: 680, y: 190 },
    };
    const visualPerception = {
      getElementById: vi.fn(),
      findElementNear: vi.fn((x: number, y: number, maxDist: number) => {
        if (Math.hypot(680 - x, 190 - y) <= maxDist) return marked;
        return undefined;
      }),
      visualizeClick: vi.fn(async () => undefined),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      visualPerception: visualPerception as never,
    });

    // Click slightly off at (675, 185) - should snap to (680, 190)
    await agent.execute({ type: 'click', data: { x: 675, y: 185 } });

    expect(visualPerception.findElementNear).toHaveBeenCalledWith(675, 185, 48);
    expect(visualPerception.visualizeClick).toHaveBeenCalledWith(680, 190);
    expect(human.moveMouse).toHaveBeenCalledWith(680, 190);
    expect(human.click).toHaveBeenCalledWith(680, 190, 'left');
  });

  it('normalizes Retina 2x coordinates when targetX exceeds CSS viewport width', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => undefined),
      evaluate: vi.fn(async () => ({ width: 1200, height: 800, dpr: 2 })),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
    });

    // Model sent (1376, 258) which is 2x Retina coordinates -> should normalize to (688, 129)
    await agent.execute({ type: 'click', data: { x: 1376, y: 258 } });

    expect(human.moveMouse).toHaveBeenCalledWith(688, 129);
    expect(human.click).toHaveBeenCalledWith(688, 129, 'left');
  });

  it('executes clickId by resolving the marked element coordinates', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const marked: MarkedElement = {
      id: 1,
      tagName: 'button',
      text: 'Submit',
      xpath: 'id("submit")',
      rect: { x: 90, y: 190, width: 20, height: 20 },
      center: { x: 100, y: 200 },
    };
    const visualPerception = {
      getElementById: vi.fn((id: number) => (id === 1 ? marked : undefined)),
      visualizeClick: vi.fn(async () => undefined),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      visualPerception: visualPerception as never,
    });

    await agent.execute({ type: 'clickId', data: { id: 1 } });

    expect(visualPerception.getElementById).toHaveBeenCalledWith(1);
    expect(visualPerception.visualizeClick).toHaveBeenCalledWith(100, 200);
    expect(human.moveMouse).toHaveBeenCalledWith(100, 200);
    expect(human.click).toHaveBeenCalledWith(100, 200, 'left');
  });

  it('rejects clickId with an unknown id instead of reporting a false success', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const visualPerception = {
      getElementById: vi.fn(() => undefined),
      visualizeClick: vi.fn(async () => undefined),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      visualPerception: visualPerception as never,
    });

    await expect(agent.execute({ type: 'clickId', data: { id: 99 } })).rejects.toThrow('no longer available');

    expect(visualPerception.getElementById).toHaveBeenCalledWith(99);
    expect(human.click).not.toHaveBeenCalled();
    expect(human.moveMouse).not.toHaveBeenCalled();
  });

  it('routes hover to humanInteraction', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
    });

    await agent.execute({ type: 'hover', data: { x: 50, y: 60 } });

    expect(human.hover).toHaveBeenCalledWith(50, 60);
  });

  it('routes selectOption to humanInteraction', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
    });

    await agent.execute({ type: 'selectOption', data: { value: 'option2' } });

    expect(human.selectOption).toHaveBeenCalledWith('option2');
  });

  it('rejects selectOption when the focused element cannot accept the option', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    human.selectOption.mockResolvedValue(false);
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
    });

    await expect(agent.execute({ type: 'selectOption', data: { value: 'option2' } }))
      .rejects.toThrow('No select element is focused');
  });

  it('routes keyPress to humanInteraction', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
    });

    await agent.execute({ type: 'keyPress', data: { key: 'Escape', modifiers: 0 } });

    expect(human.pressKey).toHaveBeenCalledWith('Escape', 0);
  });

  it('routes type through execute to humanInteraction', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
    });

    await agent.execute({ type: 'type', data: { text: 'hello', submit: true } });

    expect(human.typeText).toHaveBeenCalledWith('hello');
    expect(human.pressEnter).toHaveBeenCalled();
  });

  it('routes type with id by resolving visual element before typing', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const marked: MarkedElement = {
      id: 5,
      tagName: 'input',
      text: '',
      xpath: 'id("search")',
      rect: { x: 50, y: 60, width: 100, height: 30 },
      center: { x: 100, y: 75 },
    };
    const visualPerception = {
      getElementById: vi.fn((id: number) => (id === 5 ? marked : undefined)),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      visualPerception: visualPerception as never,
    });

    await agent.execute({ type: 'type', data: { id: 5, text: 'query', submit: true } });

    expect(visualPerception.getElementById).toHaveBeenCalledWith(5);
    expect(human.moveMouse).toHaveBeenCalledWith(100, 75);
    expect(human.click).toHaveBeenCalledWith(100, 75, 'left');
    expect(human.typeText).toHaveBeenCalledWith('query');
    expect(human.pressEnter).toHaveBeenCalled();
  });

  it('does not treat a submit input mark as a text field', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => ({})),
      evaluate: vi.fn(async () => ({ focused: true, autoFocused: true })),
    };
    const visualPerception = {
      getElementById: vi.fn(() => ({
        id: 11,
        tagName: 'input',
        inputType: 'submit',
        text: 'Pesquisa Google',
        xpath: 'id("submit")',
        rect: { x: 0, y: 0, width: 100, height: 30 },
        center: { x: 50, y: 15 },
      })),
    };
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
      visualPerception: visualPerception as never,
    });

    await expect(agent.execute({ type: 'type', data: { id: 11, text: 'coalas', submit: true } })).rejects.toThrow('is not editable');

    expect(human.click).not.toHaveBeenCalled();
    expect(browserManager.evaluate).not.toHaveBeenCalled();
    expect(human.typeText).not.toHaveBeenCalled();
    expect(human.pressEnter).not.toHaveBeenCalled();
  });

  it('does not guess a text field when no element id or editable focus exists', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => ({})),
      evaluate: vi.fn(async () => ({ focused: false })),
    };
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
    });

    await expect(agent.execute({ type: 'type', data: { text: 'coalas' } })).rejects.toThrow('No editable element available');
    expect(human.typeText).not.toHaveBeenCalled();
  });

  it('replaces existing text when type has submit: true and input already has text', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => ({})),
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('trim().length')) return 5; // tem texto existente
        return { focused: true };
      }),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
    });

    await agent.execute({ type: 'type', data: { text: 'newQuery', submit: true } });

    expect(human.replaceText).toHaveBeenCalledWith('newQuery');
    expect(human.pressEnter).toHaveBeenCalled();
  });

  it('continues typing when editable focus is recovered from the visible page surface', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => ({})),
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('trim().length')) return 0;
        return { focused: true, recovered: true };
      }),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
    });

    await agent.execute({ type: 'type', data: { text: 'post draft' } });

    expect(browserManager.evaluate).toHaveBeenCalled();
    expect(human.typeText).toHaveBeenCalledWith('post draft');
  });

  it('types after clicking a detected rich-editor or modal composition surface', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => ({})),
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('trim().length')) return 0;
        return { focused: true, clickTarget: { x: 420, y: 260 } };
      }),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
    });

    await agent.execute({ type: 'replaceText', data: { text: 'draft for rich editor' } });

    expect(browserManager.evaluate).toHaveBeenCalled();
    expect(human.moveMouse).toHaveBeenCalledWith(420, 260);
    expect(human.click).toHaveBeenCalledWith(420, 260, 'left');
    expect(human.replaceText).toHaveBeenCalledWith('draft for rich editor');
  });

  it('rejects text input when no editable surface or candidate exists', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => ({})),
      evaluate: vi.fn(async () => ({ focused: false })),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
    });

    await expect(agent.execute({ type: 'replaceText', data: { text: 'orphan text' } }))
      .rejects.toThrow('No editable element available for text input');

    expect(human.replaceText).not.toHaveBeenCalled();
  });

  it('routes toggleMode to aiControl.setMode', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
    });

    await agent.execute({ type: 'toggleMode', data: { mode: 'AI' } });

    expect(ai.setMode).toHaveBeenCalledWith('AI');
    expect(ai.getMode()).toBe('AI');
  });

  it('respects visual coordinates verbatim when typing with x, y', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const visualPerception = {
      visualizeClick: vi.fn(async () => undefined),
    };
    const browserManager = {
      ensureConnection: vi.fn(async () => ({})),
      evaluate: vi.fn(async (script: string) => { void script; return undefined; }),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
      visualPerception: visualPerception as never,
    });

    await agent.execute({ type: 'replaceText', data: { text: 'Hello visual world', x: 480, y: 210 } });

    expect(human.moveMouse).toHaveBeenCalledWith(480, 210);
    expect(human.click).toHaveBeenCalledWith(480, 210, 'left');
    expect(visualPerception.visualizeClick).toHaveBeenCalledWith(480, 210);
    expect(human.replaceText).toHaveBeenCalledWith('Hello visual world');
    const focusRecoveryScripts = browserManager.evaluate.mock.calls
      .map(([script]) => String(script))
      .filter((script) => script.includes('document.elementFromPoint'));
    expect(focusRecoveryScripts).toHaveLength(1);
    expect(focusRecoveryScripts[0]).not.toContain('target.click()');
    expect(focusRecoveryScripts[0]).not.toContain("new Event('focusin'");
  });

  it('allows only read-only probes in parallel', async () => {
    const agent = new ActionAgent({ aiControl: makeMockAIControl() as never, humanInteraction: makeHumanInteractionMock() as never });
    await expect(agent.executeParallel([{ type: 'checkCDP', data: {} }, { type: 'checkCDP', data: {} }])).resolves.toBeUndefined();
    await expect(agent.executeParallel([{ type: 'navigate', data: { url: 'https://example.com' } }])).rejects.toThrow('read-only');
  });

  it('rejects empty or malformed navigation targets before calling Chromium', async () => {
    const cdp = { Page: { enable: vi.fn(), navigate: vi.fn(async () => ({ frameId: 'frame-1' })) } };
    const browserManager = { ensureConnection: vi.fn(async () => cdp) };
    const agent = new ActionAgent({
      aiControl: makeMockAIControl('AI') as never,
      humanInteraction: makeHumanInteractionMock() as never,
      browserManager: browserManager as never,
    });

    await expect(agent.execute({ type: 'navigate', data: { url: '' } })).rejects.toThrow('vazio, inválido ou bloqueado');
    await expect(agent.execute({ type: 'navigate', data: { url: 'javascript:alert(1)' } })).rejects.toThrow('vazio, inválido ou bloqueado');
    expect(browserManager.ensureConnection).not.toHaveBeenCalled();
    expect(cdp.Page.navigate).not.toHaveBeenCalled();
  });

  it('checks Chromium navigation errors instead of reporting a successful action', async () => {
    const cdp = {
      Page: {
        enable: vi.fn(),
        navigate: vi.fn(async () => ({ frameId: 'frame-1', errorText: 'net::ERR_INVALID_URL' })),
      },
    };
    const browserManager = { ensureConnection: vi.fn(async () => cdp) };
    const agent = new ActionAgent({
      aiControl: makeMockAIControl('AI') as never,
      humanInteraction: makeHumanInteractionMock() as never,
      browserManager: browserManager as never,
    });

    await expect(agent.execute({ type: 'navigate', data: { url: 'https://example.com' } })).rejects.toThrow('net::ERR_INVALID_URL');
    expect(cdp.Page.navigate).toHaveBeenCalledWith({ url: 'https://example.com/' });
  });

  it('handles scroll command with direction and amount correctly', async () => {
    const human = makeHumanInteractionMock();
    const visualPerception = {
      markInteractiveElements: vi.fn(async () => []),
    };
    const agent = new ActionAgent({
      aiControl: makeMockAIControl() as never,
      humanInteraction: human as never,
      visualPerception: visualPerception as never,
    });

    // scroll para baixo com amount explícito
    await agent.execute({ type: 'scroll', data: { amount: 500, direction: 'down' } });
    expect(human.scrollSmooth).toHaveBeenCalledWith(500);

    // scroll para cima com amount positivo invertido para negativo
    await agent.execute({ type: 'scroll', data: { amount: 300, direction: 'up' } });
    expect(human.scrollSmooth).toHaveBeenCalledWith(-300);

    // scroll padrão sem amount (usa fallback de 400px)
    await agent.execute({ type: 'scroll', data: {} });
    expect(human.scrollSmooth).toHaveBeenCalledWith(400);

    expect(visualPerception.markInteractiveElements).toHaveBeenCalledTimes(3);
  });

  it('records immediate CDP evidence and invalidates obsolete marks upon clicking', async () => {
    const human = makeHumanInteractionMock();
    const visualPerception = {
      unmarkElements: vi.fn(async () => undefined),
      visualizeClick: vi.fn(async () => undefined),
    };
    const agent = new ActionAgent({
      aiControl: makeMockAIControl() as never,
      humanInteraction: human as never,
      visualPerception: visualPerception as never,
    });

    await agent.execute({ type: 'click', data: { x: 120, y: 340 } });

    expect(human.click).toHaveBeenCalledWith(120, 340, 'left');
    expect(visualPerception.unmarkElements).toHaveBeenCalled();

    const evidence = agent.getLastEvidence();
    expect(evidence).toBeDefined();
    expect(evidence?.kind).toBe('cdp');
    expect(evidence?.targetCoords).toEqual({ x: 120, y: 340 });
    expect(evidence?.detail).toContain('Physical CDP click dispatched at (120, 340)');
  });

  it('prioritizes semantic AX Tree targeting over coordinates when axNodeId or role/name is provided', async () => {
    const human = makeHumanInteractionMock();
    const mockCdpClient = {
      Accessibility: {
        enable: vi.fn().mockResolvedValue({}),
        getFullAXTree: vi.fn().mockResolvedValue({
          nodes: [
            {
              nodeId: 'ax-submit',
              role: { value: 'button' },
              name: { value: 'Confirmar Pedido' },
              backendDOMNodeId: 42,
            },
          ],
        }),
      },
      DOM: {
        enable: vi.fn().mockResolvedValue({}),
        getBoxModel: vi.fn().mockResolvedValue({
          model: {
            content: [200, 300, 320, 300, 320, 340, 200, 340], // center: (260, 320)
          },
        }),
      },
      Input: {
        dispatchMouseEvent: vi.fn().mockResolvedValue({}),
      },
    };

    const browserManager = {
      ensureConnection: vi.fn().mockResolvedValue(true),
      getClient: vi.fn(() => mockCdpClient),
      evaluate: vi.fn().mockResolvedValue(null),
    };

    const agent = new ActionAgent({
      aiControl: makeMockAIControl() as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
    });

    await agent.execute({
      type: 'click',
      data: {
        role: 'button',
        name: 'Confirmar Pedido',
      },
    });

    const evidence = agent.getLastEvidence();
    expect(evidence?.kind).toBe('cdp');
    expect(evidence?.detail).toContain('Semantic AX Tree click dispatched');
    expect(evidence?.targetCoords).toEqual({ x: 260, y: 320 });
    // CDP Input dispatch was used directly without humanInteraction.click physical mouse move
    expect(mockCdpClient.Input.dispatchMouseEvent).toHaveBeenCalledWith({
      type: 'mouseMoved',
      x: 260,
      y: 320,
    });
  });
});

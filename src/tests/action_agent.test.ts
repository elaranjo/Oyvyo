import { HumanInteraction } from '../ai/human_interaction';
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

function focusedBrowserFixture() {
  const client = {};
  return { getClient: () => client, captureAgentDocument: vi.fn(async () => ({})), evaluateInAgentDocument: vi.fn(async () => true), ensureConnection: vi.fn(async () => ({})), evaluateAgent: vi.fn(async (expression: string) => expression.includes('trim().length') ? 0 : { focused: true }) };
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

  it('preserves explicit CSS coordinates without selecting a nearby marked element', async () => {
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
      visualPerception: { isElementCurrent: vi.fn(async () => true), ...visualPerception } as never,
    });

    // Explicit CSS pixels remain the requested point.
    await agent.execute({ type: 'click', data: { x: 675, y: 185 } });

    expect(visualPerception.findElementNear).not.toHaveBeenCalled();
    expect(visualPerception.visualizeClick).toHaveBeenCalledWith(675, 185);
    expect(human.moveMouse).toHaveBeenCalledWith(675, 185);
    expect(human.click).toHaveBeenCalledWith(675, 185, 'left');
  });

  it('rejects out-of-viewport CSS coordinates without guessing device pixel units', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => undefined),
      evaluateAgent: vi.fn(async () => ({ width: 1200, height: 800, dpr: 2 })),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
    });

    // An out-of-viewport CSS point must not be reinterpreted as device pixels.
    await expect(agent.execute({ type: 'click', data: { x: 1376, y: 258 } })).rejects.toThrow('outside current viewport');
    expect(human.moveMouse).not.toHaveBeenCalled();
    expect(human.click).not.toHaveBeenCalled();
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
      visualPerception: { isElementCurrent: vi.fn(async () => true), ...visualPerception } as never,
    });

    await agent.execute({ type: 'clickId', data: { id: 1 } });

    expect(visualPerception.getElementById).toHaveBeenCalledWith(1);
    expect(visualPerception.visualizeClick).toHaveBeenCalledWith(100, 200);
    expect(human.moveMouse).toHaveBeenCalledWith(100, 200);
    expect(human.click).toHaveBeenCalledWith(100, 200, 'left', expect.objectContaining({ beforePress: expect.any(Function) }));
  });

  it('rechecks a marked click after pointer movement and stops before mouse press', async () => {
    const human = makeHumanInteractionMock();
    const visualPerception = { getElementById: () => ({ id: 1, tagName: 'button', center: { x: 50, y: 50 } }),
      visualizeClick: vi.fn(async () => undefined), isElementCurrent: vi.fn(async () => false) };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('USER') as never, humanInteraction: human as never, visualPerception: visualPerception as never });
    await expect(agent.execute({ type: 'clickId', data: { id: 1 } })).rejects.toThrow('no longer actionable');
    expect(human.moveMouse).toHaveBeenCalled();
    expect(human.click).not.toHaveBeenCalled();
    expect(visualPerception.isElementCurrent).toHaveBeenCalledWith(1, 'click', undefined);
  });

  it.each(['covered', 'lost-focus'])('does not type into a %s marked input', async reason => {
    const human = makeHumanInteractionMock();
    const visualPerception = {
      getElementById: () => ({ id: 1, observationId: 'observed', tagName: 'input', editable: true, center: { x: 50, y: 50 } }),
      isTextTargetFocused: vi.fn(async () => false),
      isElementCurrent: vi.fn(async () => reason !== 'covered'),
      readLiveInteractionContext: vi.fn(async () => ({ active: false })),
    };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('USER') as never, humanInteraction: human as never, visualPerception: visualPerception as never });
    await expect(agent.execute({ type: 'replaceText', data: { id: 1, text: 'private value' } })).rejects.toThrow(reason === 'covered' ? 'before focus' : 'lost focus');
    expect(human.replaceText).not.toHaveBeenCalled();
    if (reason === 'covered') expect(human.click).not.toHaveBeenCalled();
  });

  it('preserves the authorized observation while resolving a queued marked click', async () => {
    const human = makeHumanInteractionMock();
    const visualPerception = { getElementById: () => ({ id: 1, tagName: 'button', center: { x: 50, y: 50 }, observationId: 'new' }),
      visualizeClick: vi.fn(async () => undefined), isElementCurrent: vi.fn(async (_id, _operation, observationId) => observationId === 'new') };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('USER') as never, humanInteraction: human as never, visualPerception: visualPerception as never });
    await expect(agent.execute({ type: 'clickId', data: { id: 1 }, targetObservation: 'old' })).rejects.toThrow('observation expired');
    expect(visualPerception.isElementCurrent).not.toHaveBeenCalled();
    expect(human.moveMouse).not.toHaveBeenCalled();
    expect(human.click).not.toHaveBeenCalled();
  });

  it('rejects a keyboard command whose focused observation expired in the queue', async () => {
    const human = makeHumanInteractionMock();
    const visualPerception = { getAllElements: () => [{ id: 1, observationId: 'new', interactionContext: { active: true } }], readLiveInteractionContext: vi.fn() };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('USER') as never, humanInteraction: human as never, visualPerception: { isElementCurrent: vi.fn(async () => true), ...visualPerception } as never });
    await expect(agent.execute({ type: 'keyPress', data: { key: 'Enter' }, targetObservation: 'old' })).rejects.toThrow('observation or focus expired');
    expect(human.pressKey).not.toHaveBeenCalled();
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
      visualPerception: { isElementCurrent: vi.fn(async () => true), ...visualPerception } as never,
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
      browserManager: focusedBrowserFixture() as never,
    });

    await agent.execute({ type: 'type', data: { text: 'hello', submit: true } });

    expect(human.typeText).toHaveBeenCalledWith('hello');
    expect(human.pressEnter).toHaveBeenCalled();
  });

  it('routes type with id by resolving visual element before typing', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const marked: MarkedElement = {
      id: 5, observationId: 'observed',
      tagName: 'input',
      text: '',
      xpath: 'id("search")',
      rect: { x: 50, y: 60, width: 100, height: 30 },
      center: { x: 100, y: 75 },
    };
    const visualPerception = {
      isTextTargetFocused: vi.fn(async () => true),
      getElementById: vi.fn((id: number) => (id === 5 ? marked : undefined)),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: focusedBrowserFixture() as never,
      visualPerception: { isElementCurrent: vi.fn(async () => true), ...visualPerception } as never,
    });

    await agent.execute({ type: 'type', data: { id: 5, text: 'query', submit: true } });

    expect(visualPerception.getElementById).toHaveBeenCalledWith(5);
    expect(human.moveMouse).toHaveBeenCalledWith(100, 75);
    expect(human.click).toHaveBeenCalledWith(100, 75, 'left', expect.objectContaining({ beforePress: expect.any(Function) }));
    expect(human.typeText).toHaveBeenCalledWith('query', expect.objectContaining({ beforeInput: expect.any(Function), selection: expect.objectContaining({ target: { id: 5, observationId: 'observed', point: { x: 100, y: 75 } } }) }));
    expect(human.pressEnter).toHaveBeenCalled();
  });

  it('does not treat a submit input mark as a text field', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      getClient: () => ({}), captureAgentDocument: vi.fn(async () => ({})),
      ensureConnection: vi.fn(async () => ({})),
      evaluateAgent: vi.fn(async () => ({ focused: true, autoFocused: true })),
    };
    const visualPerception = {
      isTextTargetFocused: vi.fn(async () => true),
      getElementById: vi.fn(() => ({
        id: 11, observationId: 'observed',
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
      visualPerception: { isElementCurrent: vi.fn(async () => true), ...visualPerception } as never,
    });

    await expect(agent.execute({ type: 'type', data: { id: 11, text: 'coalas', submit: true } })).rejects.toThrow('is not editable');

    expect(human.click).not.toHaveBeenCalled();
    expect(browserManager.evaluateAgent).not.toHaveBeenCalled();
    expect(human.typeText).not.toHaveBeenCalled();
    expect(human.pressEnter).not.toHaveBeenCalled();
  });

  it('does not guess a text field when no element id or editable focus exists', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => ({})),
      evaluateAgent: vi.fn(async () => ({ focused: false })),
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
      evaluateAgent: vi.fn(async (expr: string) => {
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
      evaluateAgent: vi.fn(async (expr: string) => {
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

    expect(browserManager.evaluateAgent).toHaveBeenCalled();
    expect(human.typeText).toHaveBeenCalledWith('post draft');
  });

  it('does not follow an unsolicited clickTarget returned with focused state', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => ({})),
      evaluateAgent: vi.fn(async (expr: string) => {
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

    expect(browserManager.evaluateAgent).toHaveBeenCalled();
    expect(human.moveMouse).not.toHaveBeenCalled();
    expect(human.click).not.toHaveBeenCalled();
    expect(human.replaceText).toHaveBeenCalledWith('draft for rich editor');
  });

  it('rejects text input when no editable surface or candidate exists', async () => {
    const ai = makeMockAIControl('USER');
    const human = makeHumanInteractionMock();
    const browserManager = {
      ensureConnection: vi.fn(async () => ({})),
      evaluateAgent: vi.fn(async () => ({ focused: false })),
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
    const client = {};
    const browserManager = {
      getClient: () => client, captureAgentPointer: vi.fn(async () => ({})), isAgentPointerCurrent: vi.fn(async () => true), captureAgentDocument: vi.fn(async () => ({ frameId: 'frame', loaderId: 'document', epoch: 0 })), isAgentDocumentCurrent: vi.fn(async () => true),
      ensureConnection: vi.fn(async () => ({})),
      evaluateAgent: vi.fn(async (script: string) => script.includes('innerWidth') ? { width: 1200, height: 800, dpr: 1 } : { focused: true }),
    };

    const agent = new ActionAgent({
      aiControl: ai as never,
      humanInteraction: human as never,
      browserManager: browserManager as never,
      visualPerception: { isElementCurrent: vi.fn(async () => true), ...visualPerception } as never,
    });

    await agent.execute({ type: 'replaceText', data: { text: 'Hello visual world', x: 480, y: 210 } });

    expect(human.moveMouse).toHaveBeenCalledWith(480, 210);
    expect(human.click).toHaveBeenCalledWith(480, 210, 'left', expect.objectContaining({ beforePress: expect.any(Function) }));
    expect(visualPerception.visualizeClick).toHaveBeenCalledWith(480, 210);
    expect(human.replaceText).toHaveBeenCalledWith('Hello visual world');
    const focusRecoveryScripts = browserManager.evaluateAgent.mock.calls
      .map(([script]) => String(script))
      .filter((script) => script.includes('document.elementFromPoint'));
    expect(focusRecoveryScripts).toHaveLength(0);
  });

  it.each(['missing', 'unavailable'])('rejects a %s isolated viewport before moving the pointer', async mode => {
    const human = makeHumanInteractionMock();
    const browserManager = { ensureConnection: vi.fn(async () => ({})), evaluate: vi.fn(async () => ({ width: 1000, height: 800, dpr: 1 })),
      ...(mode === 'unavailable' ? { evaluateAgent: vi.fn(async () => undefined) } : {}) };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('USER') as never, humanInteraction: human as never, browserManager: browserManager as never });
    await expect(agent.execute({ type: 'click', data: { x: 40, y: 40 } })).rejects.toThrow('Isolated viewport unavailable');
    expect(browserManager.evaluate).not.toHaveBeenCalled();
    expect(human.moveMouse).not.toHaveBeenCalled();
    expect(human.click).not.toHaveBeenCalled();
  });

  it('does not assume an empty input when isolated text state is unavailable', async () => {
    const human = makeHumanInteractionMock();
    const browserManager = { ensureConnection: vi.fn(async () => ({})), evaluate: vi.fn(), evaluateAgent: vi.fn(async (expression: string) => expression.includes('trim().length') ? undefined : { focused: true }) };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('USER') as never, humanInteraction: human as never, browserManager: browserManager as never });
    await expect(agent.execute({ type: 'type', data: { text: 'private', submit: true } })).rejects.toThrow('Isolated text state unavailable');
    expect(human.typeText).not.toHaveBeenCalled(); expect(human.replaceText).not.toHaveBeenCalled(); expect(human.pressEnter).not.toHaveBeenCalled();
    expect(browserManager.evaluate).not.toHaveBeenCalled();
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
      visualPerception: { isElementCurrent: vi.fn(async () => true), ...visualPerception } as never,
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
      visualPerception: { isElementCurrent: vi.fn(async () => true), ...visualPerception } as never,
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

  it.each(['ambiguous', 'missing', 'dispatch-error'])('never substitutes coordinates when the AX target is %s', async mode => {
    const human = makeHumanInteractionMock();
    const base = { nodeId: 'ax-one', role: { value: 'button' }, name: { value: 'Confirm' }, backendDOMNodeId: 7 };
    const dispatchMouseEvent = vi.fn(async (event: { type: string }) => { if (mode === 'dispatch-error' && event.type === 'mousePressed') throw new Error('Possibly dispatched'); });
    const client = { Accessibility: { enable: vi.fn(async () => {}), getFullAXTree: vi.fn(async () => ({ nodes: mode === 'missing' ? [] : mode === 'ambiguous' ? [base, { ...base, nodeId: 'ax-two', backendDOMNodeId: 8 }] : [base] })) },
      DOM: { enable: vi.fn(async () => {}), getBoxModel: vi.fn(async () => ({ model: { content: [10,10,30,10,30,30,10,30] } })) }, Input: { dispatchMouseEvent } };
    const browserManager = { ensureConnection: vi.fn(async () => client), getClient: () => client, captureAgentDocument: vi.fn(async () => ({ frameId: 'frame', loaderId: 'document', epoch: 0 })), isAxTargetCurrent: vi.fn(async () => true) };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('USER') as never, humanInteraction: human as never, browserManager: browserManager as never });
    await expect(agent.execute({ type: 'click', data: { role: 'button', name: 'Confirm', x: 50, y: 50 } })).rejects.toThrow();
    expect(human.click).not.toHaveBeenCalled(); expect(human.moveMouse).not.toHaveBeenCalled();
    expect(dispatchMouseEvent.mock.calls.length).toBe(mode === 'dispatch-error' ? 2 : 0);
    expect(dispatchMouseEvent.mock.calls.filter(([event]) => event.type === 'mousePressed')).toHaveLength(mode === 'dispatch-error' ? 1 : 0);
  });

  it('checks the AX backend after pointer movement and stops before press when it changed', async () => {
    const dispatchMouseEvent = vi.fn(async () => {});
    const node = { nodeId: 'one', role: 'button', name: 'Confirm', backendDOMNodeId: 7, isActionable: true, bounds: { x: 0, y: 0, width: 50, height: 20 }, center: { x: 25, y: 10 } };
    const client = { Input: { dispatchMouseEvent } };
    const document = { frameId: 'frame', loaderId: 'document', epoch: 0 };
    const manager = { ensureConnection: vi.fn(async () => client), getClient: () => client, captureAgentDocument: async () => document,
      isAxTargetCurrent: vi.fn(async () => { expect(dispatchMouseEvent.mock.calls).toEqual([[{ type: 'mouseMoved', x: 25, y: 10 }]]); return false; }) };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('USER') as never, humanInteraction: makeHumanInteractionMock() as never, browserManager: manager as never });
    vi.spyOn(agent.accessibilityExtractor, 'extractTree').mockResolvedValue([node]);
    await expect(agent.execute({ type: 'click', data: { axNodeId: 'one', x: 100, y: 100 } })).rejects.toThrow('not actionable before press');
    expect(manager.isAxTargetCurrent).toHaveBeenCalledWith(client, node, document, 'click');
    expect(dispatchMouseEvent).toHaveBeenCalledTimes(1);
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
      captureAgentDocument: vi.fn(async () => ({ frameId: 'frame', loaderId: 'document', epoch: 0 })),
      isAxTargetCurrent: vi.fn(async () => true),
      evaluateAgent: vi.fn().mockResolvedValue(null),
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


describe('native task authority boundary', () => {
  it('refuses a native envelope before connecting to CDP or dispatching input', async () => {
    const ai = makeMockAIControl('AI'), human = makeHumanInteractionMock();
    const browserManager = { ensureConnection: vi.fn(async () => undefined) };
    const agent = new ActionAgent({ aiControl: ai as never, humanInteraction: human as never, browserManager: browserManager as never });
    await expect(agent.execute({ type: 'nativeTool', data: { tool: 'zoom_set', factor: 1.25 } })).rejects.toThrow('scoped Rust task executor');
    expect(browserManager.ensureConnection).not.toHaveBeenCalled();
    expect(human.click).not.toHaveBeenCalled();
  });
});

describe('AX text receiver identity', () => {
  it.each(['type','replaceText'] as const)('rejects %s when a different editable control receives focus', async type => {
    const human = makeHumanInteractionMock();
    const client = { Input: { dispatchMouseEvent: vi.fn(async () => undefined) } };
    const document = { frameId: 'frame', loaderId: 'document', epoch: 0 };
    const node = { nodeId: 'one', role: 'textbox', name: 'Original', value: 'old', backendDOMNodeId: 7, isActionable: true,
      bounds: { x: 0, y: 0, width: 50, height: 20 }, center: { x: 25, y: 10 } };
    const manager = { getClient: () => client, ensureConnection: async () => client, isAxTargetCurrent: vi.fn(async () => true),
      isAxTextTargetFocused: vi.fn(async () => false), evaluateAgent: vi.fn(async () => ({ focused: true })) };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('AI') as never, humanInteraction: human as never, browserManager: manager as never });
    vi.spyOn(agent as any, 'resolveAxTarget').mockResolvedValue({ client, node, document });
    await expect(agent.execute({ type, data: { axNodeId: 'one', text: 'PRIVATE_CANARY', submit: true } })).rejects.toThrow('AX text target lost focus or document');
    expect(manager.isAxTextTargetFocused).toHaveBeenCalledWith(client, node, document, false);
    expect(manager.evaluateAgent).not.toHaveBeenCalled();
    expect(human.typeText).not.toHaveBeenCalled(); expect(human.replaceText).not.toHaveBeenCalled(); expect(human.pressEnter).not.toHaveBeenCalled();
  });
});

describe('final pointer admission', () => {
  it.each(['clickId','click','replaceText','selectOption'] as const)('refuses %s when its observed node changes during the final move', async type => {
    let moves = 0, current = true;
    const dispatchMouseEvent = vi.fn(async event => { if (event.type === 'mouseMoved' && ++moves === 2) current = false; });
    const client = { Input: { dispatchMouseEvent } };
    const human = new HumanInteraction({ client: client as never });
    const mark = { id: 1, tagName: type === 'selectOption' ? 'SELECT' : type === 'replaceText' ? 'INPUT' : 'BUTTON', editable: true, center: { x: 20, y: 20 }, observationId: 'observed' };
    const perception = { isTextTargetFocused: vi.fn(async () => true), getElementById: () => mark, visualizeClick: async () => undefined, isElementCurrent: vi.fn(async () => current) };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('AI') as never, humanInteraction: human, visualPerception: perception as never });
    const data = type === 'replaceText' ? { id: 1, text: 'PRIVATE_CANARY' } : type === 'selectOption' ? { id: 1, value: 'two' } : { id: 1 };
    // selectOption does not perform an outer move, so its only move is final.
    if (type === 'selectOption') moves = 1;
    await expect(agent.execute({ type, data, targetObservation: 'observed' } as any)).rejects.toThrow('Observed target changed before press');
    expect(dispatchMouseEvent.mock.calls.every(([event]) => event.type === 'mouseMoved')).toBe(true);
    expect(perception.isElementCurrent).toHaveBeenLastCalledWith(1, type === 'replaceText' ? 'text' : type === 'selectOption' ? 'select' : 'click', 'observed');
  });

  it('refuses coordinate press when document or profile scope changes on the same client', async () => {
    let valid = true, moves = 0;
    const dispatchMouseEvent = vi.fn(async event => { if (event.type === 'mouseMoved' && ++moves === 2) valid = false; });
    const client = { Input: { dispatchMouseEvent } }, document = { frameId: 'frame', loaderId: 'original', epoch: 0 };
    const manager = { ensureConnection: async () => client, getClient: () => client, evaluateAgent: async () => ({ width: 800, height: 600 }),
      captureAgentDocument: vi.fn(async () => document), captureAgentPointer: vi.fn(async () => ({})), isAgentPointerCurrent: vi.fn(async () => true), isAgentDocumentCurrent: vi.fn(async () => valid) };
    const agent = new ActionAgent({ aiControl: makeMockAIControl('AI') as never, humanInteraction: new HumanInteraction({ client: client as never }), browserManager: manager as never });
    await expect(agent.execute({ type: 'click', data: { x: 20, y: 20 } })).rejects.toThrow('Pointer document or scope changed');
    expect(manager.isAgentDocumentCurrent).toHaveBeenCalledWith(client, document);
    expect(dispatchMouseEvent.mock.calls.map(([event]) => event.type)).toEqual(['mouseMoved','mouseMoved']);
  });

  it('refuses an observed ID when no verifier is available', async () => {
    const human = makeHumanInteractionMock();
    const agent = new ActionAgent({ aiControl: makeMockAIControl('AI') as never, humanInteraction: human as never,
      visualPerception: { getElementById: () => ({ id: 1, tagName: 'BUTTON', center: { x: 20, y: 20 } }) } as never });
    await expect(agent.execute({ type: 'clickId', data: { id: 1 } })).rejects.toThrow('Target verification unavailable');
    expect(human.moveMouse).not.toHaveBeenCalled(); expect(human.click).not.toHaveBeenCalled();
  });
});

// Point reference is captured before any pointer move and used after the final one.
it('refuses a coordinate click whose backend hit changes after movement', async () => {
  let current = true; const client = { Input: { dispatchMouseEvent: vi.fn(async (event: { type: string }) => { if (event.type === 'mouseMoved') current = false; }) } };
  const reference = Object.freeze({ x: 20, y: 20 });
  const manager = { ensureConnection: async () => client, getClient: () => client, evaluateAgent: async () => ({ width: 800, height: 600 }),
    captureAgentDocument: vi.fn(async () => ({})), isAgentDocumentCurrent: vi.fn(async () => true),
    captureAgentPointer: vi.fn(async () => reference), isAgentPointerCurrent: vi.fn(async () => current) };
  const agent = new ActionAgent({ aiControl: makeMockAIControl('AI') as never, humanInteraction: new HumanInteraction({ client: client as never }), browserManager: manager as never });
  await expect(agent.execute({ type: 'click', data: { x: 20, y: 20 } })).rejects.toThrow('Pointer hit target changed');
  expect(manager.isAgentPointerCurrent).toHaveBeenCalledWith(client, reference);
  expect(client.Input.dispatchMouseEvent.mock.calls.every(([event]) => event.type === 'mouseMoved')).toBe(true);
});

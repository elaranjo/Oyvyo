import { describe, expect, it, vi } from 'vitest';
import { ActionAgent } from '../agents/action_agent';
import type { AIControl } from '../ai/ai_control_mode';
import type { HumanInteraction } from '../ai/human_interaction';

const createAgent = () => {
  const aiControl = {
    getMode: vi.fn(() => 'USER'),
    setMode: vi.fn(),
    moveMouseRel: vi.fn(),
    click: vi.fn(),
    typeKey: vi.fn(),
    initVirtualDevices: vi.fn(),
    shutdown: vi.fn(),
  } as unknown as AIControl;

  const humanInteraction = {
    moveMouse: vi.fn(async () => undefined),
    click: vi.fn(async () => undefined),
    typeText: vi.fn(async () => undefined),
    pasteText: vi.fn(async () => undefined),
    scrollSmooth: vi.fn(async () => undefined),
  } as unknown as HumanInteraction;

  return { agent: new ActionAgent({ aiControl, humanInteraction }), aiControl, humanInteraction };
};

describe('ActionAgent.parseIntent', () => {
  it('parses click instructions with button inference', () => {
    const { agent } = createAgent();
    expect(agent.parseIntent('click the login button')).toEqual({
      type: 'click',
      data: { button: 'left' },
    });
    expect(agent.parseIntent('click right on the row')).toEqual({
      type: 'click',
      data: { button: 'right' },
    });
  });

  it('parses scroll instructions', () => {
    const { agent } = createAgent();
    expect(agent.parseIntent('scroll down')).toEqual({
      type: 'scroll',
      data: { amount: 400 },
    });
    expect(agent.parseIntent('scroll up a bit')).toEqual({
      type: 'scroll',
      data: { amount: -400 },
    });
  });

  it('parses movement intents', () => {
    const { agent } = createAgent();
    expect(agent.parseIntent('move left')).toEqual({
      type: 'move',
      data: { dx: -50, dy: 0, relative: true },
    });
  });

  it('parses typing intents', () => {
    const { agent } = createAgent();
    expect(agent.parseIntent('type Hello World')).toEqual({
      type: 'type',
      data: { text: 'Hello World' },
    });
  });

  it('parses toggle ai intents', () => {
    const { agent } = createAgent();
    expect(agent.parseIntent('toggle ai mode')).toEqual({
      type: 'toggleMode',
      data: { mode: 'AI' },
    });
    expect(agent.parseIntent('toggle ai mode off')).toEqual({
      type: 'toggleMode',
      data: { mode: 'USER' },
    });
  });
});

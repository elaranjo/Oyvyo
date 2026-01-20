import { describe, expect, it, vi } from 'vitest';
import { BrowserAgent } from '../agents/browser_agent';
import type { ActionAgent } from '../agents/action_agent';
import type { BrowserManager } from '../core/browser_manager';
import type { HumanInteraction } from '../ai/human_interaction';
import type { AIControl, ControlMode } from '../ai/ai_control_mode';

describe('BrowserAgent.run', () => {
  it('executes high-level actions using underlying controllers', async () => {
    const actionAgentMock = {
      execute: vi.fn(async () => undefined),
    } as unknown as ActionAgent;

    const evaluate = vi.fn(async (expression: string) => {
      if (expression.includes('getBoundingClientRect')) {
        return {
          center: { x: 100, y: 200 },
          box: { left: 50, top: 150, width: 100, height: 100 },
        };
      }
      if (expression.includes('scrollIntoView')) {
        return true;
      }
      if (expression.includes("el.value = ''")) {
        return true;
      }
      if (expression.includes('document.querySelector')) {
        return true;
      }
      return null;
    });

    const browserManagerMock = {
      evaluate,
    } as unknown as BrowserManager;

    const humanInteractionMock = {
      moveMouse: vi.fn(async () => undefined),
      click: vi.fn(async () => undefined),
      typeText: vi.fn(async () => undefined),
      scrollSmooth: vi.fn(async () => undefined),
    } as unknown as HumanInteraction;

    const modeRef: { value: ControlMode } = { value: 'USER' };
    const aiControlMock = {
      getMode: vi.fn(() => modeRef.value),
      setMode: vi.fn((mode: ControlMode) => {
        modeRef.value = mode;
      }),
      moveMouseRel: vi.fn(),
      click: vi.fn(),
      typeKey: vi.fn(),
      initVirtualDevices: vi.fn(),
      shutdown: vi.fn(),
    } as unknown as AIControl;

    const agent = new BrowserAgent({
      actionAgent: actionAgentMock,
      browserManager: browserManagerMock,
      humanInteraction: humanInteractionMock,
      aiControl: aiControlMock,
      defaultTimeoutMs: 100,
      pollIntervalMs: 5,
    });

    await agent.run([
      { type: 'goto', url: 'https://example.com' },
      { type: 'waitFor', selector: '#login' },
      { type: 'click', selector: '#login' },
      { type: 'type', selector: '#search', text: 'hello', submit: true },
      { type: 'scroll', amount: 120 },
      { type: 'pause', durationMs: 5 },
    ]);

    expect(actionAgentMock.execute).toHaveBeenCalledWith({
      type: 'navigate',
      data: { url: 'https://example.com' },
    });

    expect(humanInteractionMock.moveMouse).toHaveBeenCalledWith(100, 200);
    expect(humanInteractionMock.click).toHaveBeenCalled();
    expect(humanInteractionMock.typeText).toHaveBeenNthCalledWith(1, 'hello');
    expect(humanInteractionMock.typeText).toHaveBeenNthCalledWith(2, '\n');
    expect(humanInteractionMock.scrollSmooth).toHaveBeenCalledWith(120);

    const aiSetModeMock = (aiControlMock as unknown as { setMode: ReturnType<typeof vi.fn> }).setMode;
    expect(aiSetModeMock).toHaveBeenNthCalledWith(1, 'AI');
    expect(aiSetModeMock).toHaveBeenLastCalledWith('USER');
  });
});

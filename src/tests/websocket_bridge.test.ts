import { describe, expect, it, vi } from 'vitest';
import { WebSocketBridge } from '../ai/websocket_bridge';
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

  const agent = new ActionAgent({ aiControl, humanInteraction });
  const interpretSpy = vi.spyOn(agent, 'interpret');
  const executeSpy = vi.spyOn(agent, 'execute');

  return { agent, interpretSpy, executeSpy };
};

describe('WebSocketBridge', () => {
  it('dispatches chat messages to interpret', async () => {
    const { agent, interpretSpy } = createAgent();
    const bridge = new WebSocketBridge({ agent });

    const mockSocket = {
      on: vi.fn((event: string, callback: (...args: unknown[]) => void) => {
        if (event === 'message') {
          callback(JSON.stringify({ type: 'chat', text: 'scroll down' }));
        }
      }),
      send: vi.fn(),
      readyState: 1, // OPEN
    };

    (bridge as any).registerSocket(mockSocket);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(interpretSpy).toHaveBeenCalledWith('scroll down');
  });

  it('dispatches action messages to execute', async () => {
    const { agent, executeSpy } = createAgent();
    const bridge = new WebSocketBridge({ agent });

    const mockSocket = {
      on: vi.fn((event: string, callback: (...args: unknown[]) => void) => {
        if (event === 'message') {
          callback(
            JSON.stringify({
              type: 'action',
              command: { type: 'scroll', data: { amount: 200 } },
            })
          );
        }
      }),
      send: vi.fn(),
      readyState: 1, // OPEN
    };

    (bridge as any).registerSocket(mockSocket);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(executeSpy).toHaveBeenCalledWith({
      type: 'scroll',
      data: { amount: 200 },
    });
  });
});

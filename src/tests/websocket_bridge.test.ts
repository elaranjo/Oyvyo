import { describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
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
  const port = 9650;

  it('dispatches chat messages to interpret', async () => {
    const { agent, interpretSpy } = createAgent();
    const bridge = new WebSocketBridge({ agent });
    bridge.startServer({ port: port + 1 });
    const socket = new WebSocket(`ws://localhost:${port + 1}`);

    await new Promise((resolve) => socket.on('open', resolve));
    socket.send(JSON.stringify({ type: 'chat', text: 'scroll down' }));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(interpretSpy).toHaveBeenCalledWith('scroll down');
    socket.terminate();
    bridge.stop();
  });

  it('dispatches action messages to execute', async () => {
    const { agent, executeSpy } = createAgent();
    const bridge = new WebSocketBridge({ agent });
    bridge.startServer({ port: port + 2 });
    const socket = new WebSocket(`ws://localhost:${port + 2}`);

    await new Promise((resolve) => socket.on('open', resolve));
    socket.send(
      JSON.stringify({
        type: 'action',
        command: { type: 'scroll', data: { amount: 200 } },
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(executeSpy).toHaveBeenCalledWith({
      type: 'scroll',
      data: { amount: 200 },
    });
    socket.terminate();
    bridge.stop();
  });
});

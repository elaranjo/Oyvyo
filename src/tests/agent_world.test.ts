import { describe, expect, it, vi } from 'vitest';
import { AgentWorld } from '../core/agent_world';

function fixture() {
  const frame = { id: 'frame-main', loaderId: 'document-one', url: 'https://public.test/' };
  const client = { on: vi.fn(), Page: { enable: vi.fn(async () => {}), getFrameTree: vi.fn(async () => ({ frameTree: { frame: { ...frame } } })), createIsolatedWorld: vi.fn(async () => ({ executionContextId: 17 })) },
    Runtime: { evaluate: vi.fn(async () => ({ result: { value: 'isolated result' } })) } };
  return { client, frame, world: new AgentWorld() };
}

describe('host agent isolated world', () => {
  it('passes a bounded optional timeout to isolated evaluation', async () => {
    const { client, world } = fixture();
    expect(await world.evaluate(client as never, 'read-only snapshot', () => true, { timeoutMs: 1000 })).toBe('isolated result');
    expect(client.Runtime.evaluate).toHaveBeenCalledWith(expect.objectContaining({ contextId: 17, timeout: 1000 }));
  });
  it.each([NaN, Infinity, 0, -1, 5001])('rejects invalid optional timeout %s before transport', async timeoutMs => {
    const { client, world } = fixture();
    expect(await world.evaluate(client as never, 'read-only snapshot', () => true, { timeoutMs })).toBeUndefined();
    expect(client.Page.enable).not.toHaveBeenCalled(); expect(client.Runtime.evaluate).not.toHaveBeenCalled();
  });
  it('does not start a follow-up transport read after a read lease retires', async () => {
    const { client, world } = fixture(); let current = true;
    let settle!: (value: { result: { value: string } }) => void;
    client.Runtime.evaluate.mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    const pending = world.evaluate(client as never, 'read-only snapshot', () => current, { timeoutMs: 1000 });
    await vi.waitFor(() => expect(client.Runtime.evaluate).toHaveBeenCalledOnce());
    current = false; settle({ result: { value: 'Late private result' } });
    expect(await pending).toBeUndefined(); expect(client.Page.getFrameTree).toHaveBeenCalledTimes(1);
  });
  it('uses an explicitly isolated context without universal access and revalidates the document', async () => {
    const { client, world } = fixture();
    expect(await world.evaluate(client as never, 'trusted expression', () => true)).toBe('isolated result');
    expect(client.Page.createIsolatedWorld).toHaveBeenCalledWith({ frameId: 'frame-main', worldName: expect.stringMatching(/^oyvyo-agent-/), grantUniveralAccess: false });
    expect(client.Runtime.evaluate).toHaveBeenCalledWith({ expression: 'trusted expression', contextId: 17, awaitPromise: true, returnByValue: true });
    expect(client.Page.getFrameTree).toHaveBeenCalledTimes(2);
    await world.evaluate(client as never, 'another expression', () => true);
    expect(client.Page.createIsolatedWorld.mock.calls[0]).toEqual(client.Page.createIsolatedWorld.mock.calls[1]);
  });
  it.each(['unsupported', 'invalid-context', 'exception', 'navigation', 'scope-change', 'context-reset', 'transport'])('rejects %s without retrying in the page world', async reason => {
    const { client, frame, world } = fixture();
    let current = true;
    if (reason === 'unsupported') client.Page.createIsolatedWorld.mockRejectedValue(new Error('unsupported'));
    if (reason === 'invalid-context') client.Page.createIsolatedWorld.mockResolvedValue({ executionContextId: 0 });
    if (reason === 'exception') client.Runtime.evaluate.mockResolvedValue({ result: { value: 'forged' }, exceptionDetails: {} } as any);
    if (reason === 'transport') client.Runtime.evaluate.mockRejectedValue(new Error('Context destroyed'));
    if (reason === 'navigation' || reason === 'scope-change' || reason === 'context-reset') client.Runtime.evaluate.mockImplementation(async () => {
      if (reason === 'navigation') frame.loaderId = 'document-two';
      else if (reason === 'context-reset') (client.on.mock.calls.find(call => (call as any)[0] === 'Runtime.executionContextsCleared') as any)[1]();
      else current = false;
      return { result: { value: 'stale' } };
    });
    expect(await world.evaluate(client as never, 'trusted expression', () => current)).toBeUndefined();
    expect(client.Runtime.evaluate.mock.calls.length).toBeLessThanOrEqual(1);
    for (const call of client.Runtime.evaluate.mock.calls) expect((call as any)[0].contextId).toBe(17);
  });
  it('does not install a partially initialized event tracker or bypass it on the next call', async () => {
    const { client, world } = fixture();
    client.on.mockImplementation(() => { throw new Error('Unsupported event transport'); });
    expect(await world.evaluate(client as never, 'one', () => true)).toBeUndefined();
    expect(await world.evaluate(client as never, 'two', () => true)).toBeUndefined();
    expect(client.on).toHaveBeenCalledTimes(1);
    expect(client.Runtime.evaluate).not.toHaveBeenCalled();
  });

  it('does not execute when the initial scope is invalid', async () => {
    const { client, world } = fixture();
    expect(await world.evaluate(client as never, 'trusted expression', () => false)).toBeUndefined();
    expect(client.Page.getFrameTree).not.toHaveBeenCalled();
    expect(client.Runtime.evaluate).not.toHaveBeenCalled();
  });
});

import { expect, it, vi } from 'vitest';
import { ActionAgent } from '../agents/action_agent';

function fixture() {
  let revision = 4;
  const press = vi.fn();
  const browser = { getAgentScopeRevision: () => revision, getClient: () => client,
    ensureConnection: async () => client, evaluateAgent: vi.fn(async () => ({ width: 800, height: 600 })),
    captureAgentDocument: vi.fn(async () => ({})), captureAgentPointer: vi.fn(async () => ({})),
    releaseAgentNodeGraph: vi.fn(), isAgentNodeGraphCurrent: vi.fn(async () => true),
    isAgentDocumentCurrent: vi.fn(async () => true), isAgentPointerCurrent: vi.fn(async () => true) };
  const client = {};
  const human = { moveMouse: vi.fn(async () => {}), click: vi.fn(async (_x, _y, _button, options) => { await options?.beforePress(); press(); }) };
  const agent = new ActionAgent({ aiControl: { getMode: () => 'AI' } as never, browserManager: browser as never, humanInteraction: human as never });
  return { agent, human, browser, press, change: () => { revision += 2; } };
}
it('preserves the original grounding scope through a valid coordinate click', async () => {
  const f = fixture(); await f.agent.execute({ type: 'click', data: { x: 40, y: 50 }, groundingScopeRevision: 4 });
  expect(f.press).toHaveBeenCalledTimes(1);
});
it.each(['queued', 'move', 'pointer-check'] as const)('rejects a scope roundtrip during %s without pressing', async phase => {
  const f = fixture();
  if (phase === 'queued') f.change();
  if (phase === 'move') f.human.moveMouse.mockImplementation(async () => { f.change(); });
  if (phase === 'pointer-check') f.browser.isAgentPointerCurrent.mockImplementation(async () => { f.change(); return true; });
  await expect(f.agent.execute({ type: 'click', data: { x: 40, y: 50 }, groundingScopeRevision: 4 })).rejects.toThrow('Grounding scope lineage expired');
  expect(f.press).not.toHaveBeenCalled();
});
it.each([NaN, -1, 1.5])('rejects invalid grounding scope %s before movement', async groundingScopeRevision => {
  const f = fixture(); await expect(f.agent.execute({ type: 'click', data: { x: 40, y: 50 }, groundingScopeRevision })).rejects.toThrow('Grounding scope lineage expired');
  expect(f.human.moveMouse).not.toHaveBeenCalled(); expect(f.press).not.toHaveBeenCalled();
});
it('does not transfer coordinate grounding provenance onto a different observed target', async () => {
  const f = fixture(); await expect(f.agent.execute({ type: 'click', data: { id: 2 }, groundingScopeRevision: 4 })).rejects.toThrow('Grounding scope lineage expired');
  expect(f.press).not.toHaveBeenCalled();
});

it.each(['queued', 'pointer-admission'] as const)('refuses a replaced source graph during %s without moving or pressing', async phase => {
  const f = fixture();
  if (phase === 'queued') f.browser.isAgentNodeGraphCurrent.mockResolvedValue(false);
  else f.browser.captureAgentPointer.mockImplementation(async () => { f.browser.isAgentNodeGraphCurrent.mockResolvedValue(false); return {}; });
  await expect(f.agent.execute({ type: 'click', data: { x: 40, y: 50 }, groundingScopeRevision: 4,
    groundingNodeGraph: { kind: 'agent-node-graph-v1' } })).rejects.toThrow('Grounding node identities changed');
  expect(f.human.moveMouse).not.toHaveBeenCalled(); expect(f.press).not.toHaveBeenCalled();
});
it('admits an unchanged source graph before acquiring the existing pointer lease', async () => {
  const f = fixture(); await f.agent.execute({ type: 'click', data: { x: 40, y: 50 }, groundingScopeRevision: 4,
    groundingNodeGraph: { kind: 'agent-node-graph-v1' } });
  expect(f.browser.isAgentNodeGraphCurrent).toHaveBeenCalledTimes(3); expect(f.press).toHaveBeenCalledTimes(1);
  expect(f.browser.releaseAgentNodeGraph).toHaveBeenCalledTimes(1);
});

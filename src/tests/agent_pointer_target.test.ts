import { expect, it, vi } from 'vitest';
import { AgentPointerTargets } from '../core/agent_pointer_target';
function fixture() {
  let backendNodeId = 7, frameId = 'frame'; const border = [10, 10, 110, 10, 110, 50, 10, 50]; let current = true;
  const client = { DOM: { getNodeForLocation: vi.fn(async (point?: { x: number; y: number }) => ({ backendNodeId, frameId, point })), getBoxModel: vi.fn(async () => ({ model: { border, width: 100, height: 40 } })) } };
  const readHit = vi.fn(async (point: { x: number; y: number }) => {
    const before = await client.DOM.getNodeForLocation(point);
    const { model } = await client.DOM.getBoxModel();
    const after = await client.DOM.getNodeForLocation(point);
    if (before.backendNodeId !== after.backendNodeId || before.frameId !== after.frameId) return undefined;
    return { ...before, border: model.border };
  });
  return { readHit, targets: new AgentPointerTargets(), client: client as any, valid: vi.fn(async () => current), border, replace: () => { backendNodeId++; }, frame: () => { frameId = 'other'; }, invalidate: () => { current = false; } };
}
it('preserves fractional dispatch coordinates while checking backend hit identity and border', async () => {
  const f = fixture(), point = { x: 30.5, y: 20.5 }; const ref = await f.targets.capture(f.client, point, f.valid, f.readHit);
  expect(ref).toEqual(point); expect(Object.isFrozen(ref)).toBe(true); expect(await f.targets.isCurrent(f.client, ref!)).toBe(true);
  expect(f.client.DOM.getNodeForLocation).toHaveBeenCalledWith({ x: 30.5, y: 20.5 });
});
it.each(['replacement', 'frame', 'layout', 'document', 'forged', 'other-client'])('rejects %s without mutation or alternative lookup', async mode => {
  const f = fixture(), ref = await f.targets.capture(f.client, { x: 30, y: 20 }, f.valid, f.readHit);
  if (mode === 'replacement') f.replace(); if (mode === 'frame') f.frame(); if (mode === 'layout') f.border[0] += 5; if (mode === 'document') f.invalidate();
  expect(await f.targets.isCurrent(mode === 'other-client' ? { ...f.client } : f.client, mode === 'forged' ? { ...ref! } : ref!)).toBe(false);
});
it.each(['hit-race', 'scope-race', 'bad-box', 'transport'])('refuses capture during %s', async mode => {
  const f = fixture();
  if (mode === 'hit-race') f.client.DOM.getBoxModel.mockImplementation(async () => { f.replace(); return { model: { border: f.border, width: 100, height: 40 } }; });
  if (mode === 'scope-race') f.client.DOM.getBoxModel.mockImplementation(async () => { f.invalidate(); return { model: { border: f.border, width: 100, height: 40 } }; });
  if (mode === 'bad-box') f.client.DOM.getBoxModel.mockResolvedValue({ model: { border: [NaN], width: 100, height: 40 } });
  if (mode === 'transport') f.client.DOM.getNodeForLocation.mockRejectedValue(new Error('native unavailable'));
  expect(await f.targets.capture(f.client, { x: 30, y: 20 }, f.valid, f.readHit)).toBeUndefined();
});
it.each([NaN, Infinity, -1, 1e100])('refuses invalid coordinate %s before CDP', async x => {
  const f = fixture(); expect(await f.targets.capture(f.client, { x, y: 20 }, f.valid, f.readHit)).toBeUndefined(); expect(f.client.DOM.getNodeForLocation).not.toHaveBeenCalled();
});

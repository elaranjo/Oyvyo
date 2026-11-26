import { expect, it, vi } from 'vitest';
import { readExactPointerHit } from '../core/exact_pointer_hit';
function fixture() {
  const client = { Runtime: { evaluate: vi.fn(async () => ({ result: { objectId: 'private-node' } })), releaseObjectGroup: vi.fn(async () => ({})) },
    DOM: { describeNode: vi.fn(async () => ({ node: { backendNodeId: 7, attributes: ['value', 'PRIVATE_HOST_ONLY'] } })),
      getBoxModel: vi.fn(async () => ({ model: { border: [10, 10, 110, 10, 110, 50, 10, 50], width: 100, height: 40 } })) } };
  return client;
}
it('uses original fractional point in an explicit isolated context and retains only numerical hit metadata', async () => {
  const client = fixture(); const result = await readExactPointerHit(client as any, 42, 'root-frame', { x: 40.75, y: 30.25 });
  expect(result).toEqual({ backendNodeId: 7, frameId: 'root-frame', border: [10, 10, 110, 10, 110, 50, 10, 50] });
  expect(JSON.stringify(result)).not.toContain('PRIVATE_HOST_ONLY');
  expect(client.Runtime.evaluate).toHaveBeenCalledTimes(2);
  for (const [request] of client.Runtime.evaluate.mock.calls as any) {
    expect(request).toMatchObject({ contextId: 42, returnByValue: false }); expect(request.expression).toContain('(40.75,30.25)');
    expect(request.expression).not.toContain('Math.floor');
  }
  expect(client.Runtime.releaseObjectGroup).toHaveBeenCalledOnce();
});
it.each(['no-node', 'exception', 'description', 'geometry', 'replaced'])('releases remote objects and returns unavailable for %s', async reason => {
  const client = fixture();
  if (reason === 'no-node') client.Runtime.evaluate.mockResolvedValue({ result: {} } as any);
  if (reason === 'exception') client.Runtime.evaluate.mockResolvedValue({ exceptionDetails: {}, result: {} } as any);
  if (reason === 'description') client.DOM.describeNode.mockRejectedValue(new Error('native unavailable'));
  if (reason === 'geometry') client.DOM.getBoxModel.mockResolvedValue({ model: { border: [NaN], width: 100, height: 40 } });
  if (reason === 'replaced') client.DOM.describeNode.mockResolvedValueOnce({ node: { backendNodeId: 7, attributes: [] } }).mockResolvedValueOnce({ node: { backendNodeId: 8, attributes: [] } });
  expect(await readExactPointerHit(client as any, 42, 'root-frame', { x: 40.75, y: 30.25 })).toBeUndefined();
  expect(client.Runtime.releaseObjectGroup).toHaveBeenCalledOnce();
});

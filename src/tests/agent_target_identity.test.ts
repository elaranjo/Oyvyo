import { expect, it } from 'vitest';
import { scopedTargetNodeId, validateTargetIdentities } from '../core/agent_target_identity';
const document = 'a'.repeat(32), element = 'b'.repeat(32);
const content = { window: { document_id: document } } as any;
it('encodes opaque document/element correlation without replacing numeric execution IDs', () => {
  const nodeId = scopedTargetNodeId(document, element);
  expect(nodeId).toBe(`agent-element-v1:${document}:${element}`);
  expect(validateTargetIdentities([{ nodeId }], content)).toBe(true);
  expect(validateTargetIdentities([{ nodeId: 'legacy-node' }])).toBe(false);
});
it.each(['wrong-document', 'missing-window', 'duplicate', 'uppercase', 'case-prefix', 'trailing', 'reserved-prefix'])('rejects %s correlation', reason => {
  let id = scopedTargetNodeId(document, element);
  if (reason === 'wrong-document') id = scopedTargetNodeId('c'.repeat(32), element);
  if (reason === 'uppercase') id = id.toUpperCase().replace('AGENT-ELEMENT-V1', 'agent-element-v1');
  if (reason === 'case-prefix') id = id.replace('agent-element-v1', 'AGENT-ELEMENT-V1');
  if (reason === 'trailing') id += ':authority';
  if (reason === 'reserved-prefix') id = 'agent-element-v1-forged';
  expect(() => validateTargetIdentities(reason === 'duplicate' ? [{ nodeId: id }, { nodeId: id }] : [{ nodeId: id }],
    reason === 'missing-window' ? undefined : content)).toThrow('Invalid scoped target identity');
});

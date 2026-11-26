import type { PageContentEvidence } from './agent_page_content';
const PREFIX = 'agent-element-v1';
const HEX = /^[a-f\d]{32}$/;
export function scopedTargetNodeId(document: string, element: string): string {
  if (!HEX.test(document) || !HEX.test(element)) throw new Error('Invalid scoped target identity');
  return `${PREFIX}:${document}:${element}`;
}
/** Opaque correlation only. Execution still requires the current numeric target. */
export function validateTargetIdentities(nodes: Array<{ nodeId?: unknown }>, content?: PageContentEvidence): boolean {
  const seen = new Set<string>();
  let hasScopedIdentity = false;
  for (const node of nodes) {
    if (typeof node.nodeId !== 'string' || node.nodeId.slice(0, PREFIX.length).toLowerCase() !== PREFIX) continue;
    const parts = node.nodeId.split(':');
    if (parts.length !== 3 || parts[0] !== PREFIX || !HEX.test(parts[1]) || !HEX.test(parts[2]) ||
        !content?.window || parts[1] !== content.window.document_id || seen.has(node.nodeId)) {
      throw new Error('Invalid scoped target identity');
    }
    seen.add(node.nodeId); hasScopedIdentity = true;
  }
  return hasScopedIdentity;
}

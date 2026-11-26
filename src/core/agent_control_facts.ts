import type { MarkedElement } from '../ai/visual_perception';
import type { ObservationWindowEvidence } from './agent_observation_window';
export const CONTROL_FACTS_CAPABILITY = 'agent.typed-control-observation.v1';
export interface ControlFact {
  target_id: number; node_id: string;
  visible?: boolean; enabled?: boolean; expanded?: boolean; checked?: boolean; selected?: boolean;
  value_status: 'complete' | 'empty' | 'partial' | 'unavailable' | 'protected';
  text_status: 'complete' | 'partial' | 'unavailable' | 'protected'; text?: string;
}
export interface ControlFacts { schema_version: 1; document_id: string; capture_epoch: number; controls: ControlFact[] }
const booleans = ['visible', 'enabled', 'expanded', 'checked', 'selected'] as const;
const statuses = ['complete', 'partial', 'unavailable', 'protected'];
const marker = /\[redacted\]|%5bredacted%5d|\[private-input:/i;
export function validateControlFacts(facts: ControlFacts, window: ObservationWindowEvidence | undefined,
  nodes?: readonly { targetId: unknown; nodeId: unknown }[]): void {
  const invalid = () => { throw new Error('Invalid typed control observation facts'); };
  if (!facts || !window || window.status !== 'consistent' || Object.keys(facts).length !== 4 ||
      facts.schema_version !== 1 || !/^[a-f0-9]{32}$/.test(facts.document_id) || !Number.isSafeInteger(facts.capture_epoch) || facts.capture_epoch < 0 || facts.document_id !== window.document_id || facts.capture_epoch !== window.capture_epoch ||
      !Array.isArray(facts.controls) || facts.controls.length > 120 || Buffer.byteLength(JSON.stringify(facts)) > 49152) invalid();
  if (nodes?.some(node => typeof node.targetId !== 'number' || !Number.isInteger(node.targetId) || node.targetId < 0 || node.targetId > 0xffff_ffff || typeof node.nodeId !== 'string')) invalid();
  const ids = new Set<number>(), identities = new Set<string>();
  for (const fact of facts.controls) {
    if (!fact || typeof fact !== 'object' || !Object.hasOwn(fact, 'target_id') || !Object.hasOwn(fact, 'node_id') ||
        !Object.hasOwn(fact, 'value_status') || !Object.hasOwn(fact, 'text_status') ||
        Object.keys(fact).some(key => !['target_id', 'node_id', 'value_status', 'text_status', 'text', ...booleans].includes(key)) ||
        !Number.isInteger(fact.target_id) || fact.target_id < 0 || fact.target_id > 0xffff_ffff || ids.has(fact.target_id) ||
        typeof fact.node_id !== 'string' || !/^agent-element-v1:[a-f0-9]{32}:[a-f0-9]{32}$/.test(fact.node_id) || fact.node_id.split(':')[1] !== facts.document_id || identities.has(fact.node_id) ||
        ![...statuses, 'empty'].includes(fact.value_status) || !statuses.includes(fact.text_status) ||
        booleans.some(key => Object.hasOwn(fact, key) && typeof fact[key] !== 'boolean') ||
        (fact.text_status === 'complete' ? typeof fact.text !== 'string' || fact.text.length > 80 || Buffer.from(fact.text).toString('utf8') !== fact.text || marker.test(fact.text) : Object.hasOwn(fact, 'text'))) invalid();
    if (nodes) {
      const matching = nodes.filter(node => node.targetId === fact.target_id);
      if (matching.length > 1 || matching.some(node => node.nodeId !== fact.node_id)) invalid();
    }
    ids.add(fact.target_id); identities.add(fact.node_id);
  }
}
/** Only already sanitized marks from the acquisition window. No new raw value
 * is exported; completeness describes the existing value projection. */
export function projectControlFacts(marks: readonly MarkedElement[], window: ObservationWindowEvidence): ControlFacts {
  const controls: ControlFact[] = [];
  if (window.status === 'consistent') for (const mark of marks.slice(0, 120)) {
    if (!mark.targetIdentity || !mark.observable) continue;
    const observed = mark.observable;
    const protectedData = mark.valueRedacted === true || mark.contextRedacted === true || mark.inputType === 'password';
    const textProtected = protectedData || (typeof observed.text === 'string' && marker.test(observed.text));
    const fact: ControlFact = { target_id: mark.id, node_id: `agent-element-v1:${window.document_id}:${mark.targetIdentity}`,
      value_status: protectedData ? 'protected' : observed.value_status,
      text_status: textProtected ? 'protected' : observed.text_complete === true && typeof observed.text === 'string' ? 'complete' : typeof observed.text === 'string' ? 'partial' : 'unavailable' };
    for (const key of booleans) if (typeof observed[key] === 'boolean') fact[key] = observed[key];
    if (fact.text_status === 'complete') fact.text = observed.text;
    controls.push(fact);
  }
  const result: ControlFacts = { schema_version: 1, document_id: window.document_id, capture_epoch: window.capture_epoch, controls };
  validateControlFacts(result, window); return result;
}

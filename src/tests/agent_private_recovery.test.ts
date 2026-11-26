import { EventEmitter } from 'node:events';
import { expect, it } from 'vitest';
import { AgentPrivateInputs } from '../security/agent_private_input';
import type { OperationalRecoveryEntry } from '../core/operational_recovery';
function fixture() {
  const scope = { profileId: 'profile', tabId: 'tab', url: 'https://form.test/current' };
  const inputs = new AgentPrivateInputs(scope), view = Object.assign(new EventEmitter(), { isDestroyed: () => false });
  inputs.watchDestruction(view, () => inputs.revoke());
  const entry: OperationalRecoveryEntry = { task_id: 'task', objective_revision: 2, revision: 4, record_sha256: 'a'.repeat(64), objective: 'Find senha=[redacted]', needs_user_input: true,
    stage: 'planning', disposition: 'suspended', budget: { action_used: 1, action_limit: 4, planning_used: 3, planning_limit: 32 }, active_owner: false };
  const value = 'HOST_RECOVERY_SECRET_123';
  const text = `Find senha="${value}"`;
  return { inputs, view, entry, scope, value, text };
}
it('mints an opaque immutable source-bound lease and keeps all raw values host-only', () => {
  const f = fixture(), lease = f.inputs.prepareRecoveryInput(f.entry, f.text);
  expect(lease).toEqual({ kind: 'recovery-private-input-v1' }); expect(Object.isFrozen(lease)).toBe(true);
  const restored = f.inputs.readRecoveryInput(lease, f.entry, f.scope);
  expect(restored.objective).toMatch(/^Find senha=\[private-input:v1:[a-f0-9]{32}\]$/);
  expect(JSON.stringify([f.inputs, lease, restored])).not.toContain(f.value);
});
it('restored values still require current origin, purpose and approval before physical command resolution', () => {
  const f = fixture(), lease = f.inputs.prepareRecoveryInput(f.entry, f.text);
  const ref = f.inputs.readRecoveryInput(lease, f.entry, f.scope).objective.match(/\[private-input:v1:[a-f0-9]{32}\]/)![0];
  const action = { actionId: 'action', actionType: 'type' as const, targetId: 1, value: ref };
  const command = { type: 'replaceText' as const, data: { id: 1, text: ref } };
  const scope = { ...f.scope, taskId: 'task', fieldOrigin: 'https://form.test', destinationOrigin: 'https://form.test', approved: false };
  expect(() => f.inputs.resolveCommand(action, command, scope)).toThrow();
  expect(() => f.inputs.resolveCommand(action, command, { ...scope, approved: true, destinationOrigin: 'https://foreign.test' })).toThrow();
  expect(f.inputs.resolveCommand(action, command, { ...scope, approved: true })).toMatchObject({ data: { text: f.value } });
});
it.each(['copy', 'other-store', 'profile', 'tab', 'origin', 'revision', 'hash', 'budget', 'objective', 'owner', 'revoke', 'clear', 'destroy', 'retire'])('refuses %s lease reuse without returning input', mode => {
  const f = fixture(), lease = f.inputs.prepareRecoveryInput(f.entry, f.text);
  const scope = { ...f.scope }, entry = structuredClone(f.entry);
  if (mode === 'profile') scope.profileId = 'other';
  if (mode === 'tab') scope.tabId = 'other';
  if (mode === 'origin') scope.url = 'https://foreign.test';
  if (mode === 'revision') entry.revision++;
  if (mode === 'hash') entry.record_sha256 = 'b'.repeat(64);
  if (mode === 'budget') entry.budget.planning_used = 0;
  if (mode === 'objective') entry.objective = 'Different';
  if (mode === 'owner') entry.active_owner = true;
  if (mode === 'revoke') f.inputs.revoke();
  if (mode === 'clear') f.inputs.clear();
  if (mode === 'destroy') f.view.emit('destroyed');
  if (mode === 'retire') f.inputs.retireRecoveryInput(lease);
  const store = mode === 'other-store' ? new AgentPrivateInputs(f.scope) : f.inputs;
  expect(() => store.readRecoveryInput(mode === 'copy' ? { ...lease } : lease, entry, scope)).toThrow();
});
it.each(['changed-goal', 'provided-reference', 'no-dependency', 'owned', 'other-task', 'no-view', 'no-origin'])('refuses %s preparation', mode => {
  const f = fixture(); let text = f.text, inputs = f.inputs;
  if (mode === 'changed-goal') text = `Buy senha="${f.value}"`;
  if (mode === 'provided-reference') text = `Find senha="[private-input:v1:${'a'.repeat(32)}]"`;
  if (mode === 'no-dependency') f.entry.needs_user_input = false;
  if (mode === 'owned') f.entry.active_owner = true;
  if (mode === 'other-task') f.inputs.bindTask('different-task');
  if (mode === 'no-view') inputs = new AgentPrivateInputs(f.scope);
  if (mode === 'no-origin') { inputs = new AgentPrivateInputs({ ...f.scope, url: 'about:blank' }); inputs.watchDestruction(f.view, () => {}); }
  expect(() => inputs.prepareRecoveryInput(f.entry, text)).toThrow();
});
it('returns copied reference metadata and does not mutate the source or revive a retired token', () => {
  const f = fixture(), original = structuredClone(f.entry), lease = f.inputs.prepareRecoveryInput(f.entry, f.text);
  const first = f.inputs.readRecoveryInput(lease, f.entry, f.scope); first.objective = 'changed';
  expect(f.inputs.readRecoveryInput(lease, f.entry, f.scope).objective).not.toBe('changed'); expect(f.entry).toEqual(original);
  f.inputs.retireRecoveryInput(lease); f.inputs.retireRecoveryInput(lease);
  expect(() => f.inputs.readRecoveryInput(lease, f.entry, f.scope)).toThrow();
});

it('restores an existing checkpoint whose assignment sanitizer retained a closing syntax quote', () => {
  const f = fixture(); f.entry.objective += '"';
  const lease = f.inputs.prepareRecoveryInput(f.entry, f.text);
  const restored = f.inputs.readRecoveryInput(lease, f.entry, f.scope);
  expect(restored.objective).toMatch(/^Find senha=\[private-input:v1:[a-f0-9]{32}\]"$/);
  expect(f.inputs.checkpointMinimizer({ taskId: 'task', ...f.scope })(restored.objective).text).toBe(f.entry.objective);
});

it('registers explicit slot values without requiring credential patterns or changing public wording', () => {
  const f = fixture(); f.entry.objective = 'Find [redacted] near [redacted]';
  const values = ['arbitrary private phrase', 'second private phrase'];
  const lease = f.inputs.prepareRecoveryValues(f.entry, values), restored = f.inputs.readRecoveryInput(lease, f.entry, f.scope);
  expect(restored.objective.replace(/\[private-input:v1:[a-f0-9]{32}\]/g, '[redacted]')).toBe(f.entry.objective);
  expect(JSON.stringify([lease, restored, f.inputs])).not.toContain(values[0]);
});
it.each([{ values: [] }, { values: ['only-one', 'extra'] }, { values: [''] }, { values: ['x'.repeat(4097)] }])('rejects missing, extra or invalid explicit values $values', ({ values }) => {
  const f = fixture(); expect(() => f.inputs.prepareRecoveryValues(f.entry, values)).toThrow();
});
it('treats private-reference-looking slot values as literal secrets without acquiring another reference authority', () => {
  const f = fixture(), literal = `[private-input:v1:${'b'.repeat(32)}]`;
  const lease = f.inputs.prepareRecoveryValues(f.entry, [literal]), restored = f.inputs.readRecoveryInput(lease, f.entry, f.scope);
  expect(restored.objective).not.toContain(literal);
  expect(f.inputs.checkpointMinimizer({ taskId: 'task', ...f.scope })(restored.objective).text).toBe(f.entry.objective);
});

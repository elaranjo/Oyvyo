import { EventEmitter } from 'node:events';
import { expect, it } from 'vitest';
import { AgentPrivateInputs } from '../security/agent_private_input';
import type { OperationalRecoveryEntry } from '../core/operational_recovery';
import type { RecoveryInputCatalog } from '../core/operational_recovery_inputs';
function fixture() {
  const scope = { profileId: 'profile', tabId: 'tab', url: 'https://form.test/current' };
  const inputs = new AgentPrivateInputs(scope), view = Object.assign(new EventEmitter(), { isDestroyed: () => false });
  inputs.watchDestruction(view, () => inputs.revoke());
  const entry: OperationalRecoveryEntry = { task_id: 'task', objective_revision: 2, revision: 4, record_sha256: 'a'.repeat(64), objective: 'Inspect public receipt', needs_user_input: true,
    stage: 'planning', disposition: 'suspended', budget: { action_used: 1, action_limit: 4, planning_used: 3, planning_limit: 32 }, active_owner: false };
  const catalog: RecoveryInputCatalog = { schema_version: 1, selection: { profile_id: 'profile', task_id: 'task', objective_revision: 2, revision: 4, record_sha256: 'a'.repeat(64) }, availability: 'available', fields: [
    { id: 'objective', text: entry.objective, needs_user_input: false },
    { id: 'strategy', text: 'Use [redacted] without submitting', needs_user_input: true },
    { id: 'pending_expectation', text: 'Observe [redacted][redacted] 日本', needs_user_input: true },
    { id: 'attempt:a:hypothesis', text: '', needs_user_input: false },
    { id: 'attempt:a:expected_effect', text: 'Observe public receipt', needs_user_input: false },
    { id: 'attempt:a:strategy', text: 'Use [redacted]', needs_user_input: true },
    { id: 'next_requirement:missing_delivery', text: 'Need [redacted]', needs_user_input: true },
    { id: 'next_requirement:next_step', text: 'Inspect receipt', needs_user_input: false }
  ] };
  const values = [{ id: 'strategy', values: ['HOST_STRATEGY_SECRET'] }, { id: 'pending_expectation', values: ['HOST_EFFECT_SECRET', 'HOST_EFFECT_SECOND'] },
    { id: 'attempt:a:strategy', values: ['HOST_STRATEGY_SECRET'] }, { id: 'next_requirement:missing_delivery', values: ['HOST_MISSING_SECRET'] }];
  return { scope, inputs, view, entry, catalog, values };
}
it('keeps public objective/fields and restores all private field classes in a host-only lease', () => {
  const f = fixture(), original = structuredClone(f.catalog), lease = f.inputs.prepareRecoveryFieldValues(f.entry, f.catalog, f.values);
  const restored = f.inputs.readRecoveryInput(lease, f.entry, f.scope);
  expect(restored.objective).toBe(f.entry.objective);
  expect(restored.fields?.map(field => ({ ...field, text: field.text.replace(/\[private-input:v1:[a-f0-9]{32}\]/g, '[redacted]') }))).toEqual(f.catalog.fields.map(({ id, text }) => ({ id, text })));
  expect(restored.fields?.[1].text.match(/\[private-input:v1:[a-f0-9]{32}\]/)?.[0]).toBe(restored.fields?.[5].text.match(/\[private-input:v1:[a-f0-9]{32}\]/)?.[0]);
  expect(JSON.stringify([f.inputs, lease, restored])).not.toContain('HOST_'); expect(f.catalog).toEqual(original);
  f.values[0].values[0] = 'CHANGED'; f.catalog.fields[1].text = 'CHANGED'; restored.fields![1].text = 'CHANGED';
  expect(f.inputs.readRecoveryInput(lease, f.entry, f.scope).fields![1].text).toMatch(/^Use \[private-input:v1:/);
});
it('requires purpose, approval and current origin to resolve a restored non-objective value', () => {
  const f = fixture(), lease = f.inputs.prepareRecoveryFieldValues(f.entry, f.catalog, f.values);
  const ref = f.inputs.readRecoveryInput(lease, f.entry, f.scope).fields![1].text.match(/\[private-input:v1:[a-f0-9]{32}\]/)![0];
  const action = { actionId: 'action', actionType: 'type' as const, targetId: 1, value: ref }, command = { type: 'replaceText' as const, data: { id: 1, text: ref } };
  const scope = { ...f.scope, taskId: 'task', fieldOrigin: 'https://form.test', destinationOrigin: 'https://form.test', approved: false };
  expect(() => f.inputs.resolveCommand(action, command, scope)).toThrow();
  expect(() => f.inputs.resolveCommand(action, command, { ...scope, approved: true, destinationOrigin: 'https://other.test' })).toThrow();
  expect(f.inputs.resolveCommand(action, command, { ...scope, approved: true })).toMatchObject({ data: { text: 'HOST_STRATEGY_SECRET' } });
});
it.each(['missing', 'extra', 'order', 'wrong-id', 'sparse-field', 'sparse-value', 'empty', 'oversized', 'unknown-key', 'legacy', 'revision', 'profile', 'public-text', 'unfillable'])('rejects %s before registering any raw value', mode => {
  const f = fixture();
  if (mode === 'missing') f.values.pop();
  if (mode === 'extra') f.values.push({ id: 'objective', values: ['EXTRA'] });
  if (mode === 'order') f.values.reverse();
  if (mode === 'wrong-id') f.values[0].id = 'objective';
  if (mode === 'sparse-field') delete f.values[0];
  if (mode === 'sparse-value') delete f.values[0].values[0];
  if (mode === 'empty') f.values[0].values[0] = '';
  if (mode === 'oversized') f.values[0].values[0] = 'x'.repeat(4097);
  if (mode === 'unknown-key') Object.assign(f.values[0], { text: 'public rewrite' });
  if (mode === 'legacy') { f.catalog.availability = 'legacy_coverage_unavailable'; f.catalog.fields = []; }
  if (mode === 'revision') f.catalog.selection.revision++;
  if (mode === 'profile') f.catalog.selection.profile_id = 'other';
  if (mode === 'public-text') f.catalog.fields[0].text = 'Different objective';
  if (mode === 'unfillable') f.catalog.fields[1].text = 'Missing without source slot';
  expect(() => f.inputs.prepareRecoveryFieldValues(f.entry, f.catalog, f.values)).toThrow(); expect(f.inputs.hasValues).toBe(false);
});
it.each(['copy', 'other-store', 'profile', 'tab', 'origin', 'revision', 'hash', 'budget', 'objective', 'owner', 'revoke', 'clear', 'destroy', 'retire'])('invalidates complete-field lease on %s', mode => {
  const f = fixture(), lease = f.inputs.prepareRecoveryFieldValues(f.entry, f.catalog, f.values), entry = structuredClone(f.entry), scope = { ...f.scope };
  if (mode === 'profile') scope.profileId = 'other'; if (mode === 'tab') scope.tabId = 'other'; if (mode === 'origin') scope.url = 'https://other.test';
  if (mode === 'revision') entry.revision++; if (mode === 'hash') entry.record_sha256 = 'b'.repeat(64); if (mode === 'budget') entry.budget.planning_used = 0;
  if (mode === 'objective') entry.objective = 'Different'; if (mode === 'owner') entry.active_owner = true;
  if (mode === 'revoke') f.inputs.revoke(); if (mode === 'clear') f.inputs.clear(); if (mode === 'destroy') f.view.emit('destroyed'); if (mode === 'retire') f.inputs.retireRecoveryInput(lease);
  const store = mode === 'other-store' ? new AgentPrivateInputs(f.scope) : f.inputs;
  expect(() => store.readRecoveryInput(mode === 'copy' ? { ...lease } : lease, entry, scope)).toThrow();
});
it('rolls back newly registered values when minimization would rewrite public source text', () => {
  const f = fixture(); f.catalog.fields[7].text = 'Inspect HOST_STRATEGY_SECRET';
  expect(() => f.inputs.prepareRecoveryFieldValues(f.entry, f.catalog, f.values)).toThrow(); expect(f.inputs.hasValues).toBe(false);
});
it('enforces existing registry capacity atomically and preserves already registered values', () => {
  const f = fixture(); f.inputs.prepare('senha="ALREADY_REGISTERED"');
  f.catalog.fields[1].text = Array.from({ length: 32 }, () => '[redacted]').join(' '); f.values[0].values = Array.from({ length: 32 }, (_, i) => `new-value-${i}`);
  expect(() => f.inputs.prepareRecoveryFieldValues(f.entry, f.catalog, f.values)).toThrow(); expect(f.inputs.hasValues).toBe(true);
  expect(f.inputs.sanitizeText('ALREADY_REGISTERED')).toBe('[redacted]'); expect(f.inputs.sanitizeText('new-value-0')).toBe('new-value-0');
});
it('treats reference-shaped input as literal private data without inheriting its authority', () => {
  const f = fixture(), literal = `[private-input:v1:${'b'.repeat(32)}]`; f.values[0].values[0] = literal;
  const lease = f.inputs.prepareRecoveryFieldValues(f.entry, f.catalog, f.values), restored = f.inputs.readRecoveryInput(lease, f.entry, f.scope);
  expect(JSON.stringify(restored)).not.toContain(literal); expect(f.inputs.checkpointMinimizer({ taskId: 'task', ...f.scope })(restored.fields![1].text).text).toBe(f.catalog.fields[1].text);
});
it('restores private objective too while preserving a public literal redaction marker', () => {
  const f = fixture(); f.entry.objective = 'Inspect [redacted]'; f.catalog.fields[0] = { id: 'objective', text: f.entry.objective, needs_user_input: true };
  f.catalog.fields[7].text = 'Public literal [redacted]'; f.values.unshift({ id: 'objective', values: ['HOST_OBJECTIVE_SECRET'] });
  const lease = f.inputs.prepareRecoveryFieldValues(f.entry, f.catalog, f.values), restored = f.inputs.readRecoveryInput(lease, f.entry, f.scope);
  expect(restored.objective).toBe(restored.fields![0].text); expect(restored.objective).toMatch(/^Inspect \[private-input:v1:/);
  expect(restored.fields![7].text).toBe('Public literal [redacted]');
});
it('refuses reference expansion beyond the native field byte budget and rolls back its values', () => {
  const f = fixture(); f.catalog.fields[1].text = 'x'.repeat(16360) + '[redacted]';
  expect(() => f.inputs.prepareRecoveryFieldValues(f.entry, f.catalog, f.values)).toThrow(); expect(f.inputs.hasValues).toBe(false);
});
it('failed preparation preserves a previously minted lease and its exact private entries', () => {
  const f = fixture(), lease = f.inputs.prepareRecoveryFieldValues(f.entry, f.catalog, f.values), restored = f.inputs.readRecoveryInput(lease, f.entry, f.scope);
  const next = structuredClone(f.catalog); next.fields[7].text = 'Inspect NEW_SECRET'; const values = structuredClone(f.values); values[0].values[0] = 'NEW_SECRET';
  expect(() => f.inputs.prepareRecoveryFieldValues(f.entry, next, values)).toThrow();
  expect(f.inputs.readRecoveryInput(lease, f.entry, f.scope)).toEqual(restored); expect(f.inputs.sanitizeText('NEW_SECRET')).toBe('NEW_SECRET');
});

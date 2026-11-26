import { validateRecoveryAssessmentContext } from '../core/operational_recovery_assessment';
import { expect, it, vi } from 'vitest';
import { isRecoveryAdmissionRequest, recoveryReentryMatchesObjective, sameRecoveryAdmission, validateRecoveryAdmissionReply } from '../core/operational_recovery';
import { RustSidecarClient } from '../core/rust_sidecar_client';
const ref = `[private-input:v1:${'a'.repeat(32)}]`;
function fixture() {
  const entry = { task_id: 'task', objective_revision: 2, revision: 4, record_sha256: 'a'.repeat(64), objective: 'Find [redacted] and [redacted]', needs_user_input: true,
    stage: 'planning' as const, disposition: 'suspended' as const, budget: { action_used: 1, action_limit: 4, planning_used: 3, planning_limit: 32 }, active_owner: false };
  const target = { profile_id: 'profile', tab_id: 'tab', window_id: 'window' };
  const reentry = { objective: `Find ${ref} and ${ref}` };
  const request = { profile_id: 'profile', objective_revision: 2, revision: 4, record_sha256: 'a'.repeat(64), target, cloud_enabled: false, decision: 'recover' as const,
    expected_budget: entry.budget, expected_stage: entry.stage, expected_missing_input: true, reentry };
  const state = { task_id: 'task', status: 'Suspended', step_count: 1, active_url: '', last_action: null };
  const receipt = { schema_version: 1, task_id: 'task', source: structuredClone(request), claimed_revision: 5, claimed_sha256: 'b'.repeat(64), prior_stage: 'planning', observation_floor: 3, needs_user_input: false, budget: entry.budget };
  return { entry, target, reentry, request, state, receipt };
}
it('accepts exact opaque slot restoration and binds the lowered live missing flag to its request', () => {
  const f = fixture(); expect(recoveryReentryMatchesObjective(f.entry.objective, f.reentry)).toBe(true);
  expect(isRecoveryAdmissionRequest(f.request)).toBe(true);
  expect(validateRecoveryAdmissionReply(f.receipt, f.state, 'task', f.request)).toEqual(f.receipt);
});
it.each(['raw', 'changed-goal', 'extra-slot', 'missing-slot', 'expired', 'unknown-key', 'null', 'undefined', 'uppercase', 'nul', 'oversize'])('refuses %s restoration', mode => {
  const f = fixture(); let input: unknown = f.reentry;
  if (mode === 'raw') input = { objective: 'Find raw-secret and raw-secret' };
  if (mode === 'changed-goal') input = { objective: `Buy ${ref} and ${ref}` };
  if (mode === 'extra-slot') input = { objective: `${f.reentry.objective}${ref}` };
  if (mode === 'missing-slot') input = { objective: `Find ${ref} and [redacted]` };
  if (mode === 'expired') input = { objective: 'Find [private-input:expired] and [private-input:expired]' };
  if (mode === 'unknown-key') input = { ...f.reentry, value: 'raw-secret' };
  if (mode === 'null') input = null;
  if (mode === 'undefined') input = undefined;
  if (mode === 'uppercase') input = { objective: f.reentry.objective.replaceAll('a', 'A') };
  if (mode === 'nul') input = { objective: `${f.reentry.objective}\0` };
  if (mode === 'oversize') input = { objective: `${f.reentry.objective}${'é'.repeat(8193)}` };
  expect(recoveryReentryMatchesObjective(f.entry.objective, input)).toBe(false);
});
it.each(['drop', 'substitute', 'missing-flag', 'budget', 'scope', 'unknown'])('rejects %s in an otherwise valid restoration receipt', mode => {
  const f = fixture(), receipt: any = structuredClone(f.receipt);
  if (mode === 'drop') delete receipt.source.reentry;
  if (mode === 'substitute') receipt.source.reentry.objective = receipt.source.reentry.objective.replaceAll('a'.repeat(32), 'b'.repeat(32));
  if (mode === 'missing-flag') receipt.needs_user_input = true;
  if (mode === 'budget') receipt.budget.planning_used = 0;
  if (mode === 'scope') receipt.source.target.tab_id = 'other';
  if (mode === 'unknown') receipt.source.reentry.value = 'raw';
  expect(() => validateRecoveryAdmissionReply(receipt, f.state, 'task', f.request)).toThrow();
});
it('does not accept reference restoration without a declared dependency or conflate retirement sources', () => {
  const f = fixture(); expect(isRecoveryAdmissionRequest({ ...f.request, expected_missing_input: false })).toBe(false);
  expect(sameRecoveryAdmission(f.request, { ...f.request, reentry: { objective: f.reentry.objective.replaceAll('a'.repeat(32), 'b'.repeat(32)) } })).toBe(false);
  const old: any = { ...f.request }; delete old.reentry;
  expect(sameRecoveryAdmission(f.request, old)).toBe(false);
  expect(() => validateRecoveryAdmissionReply({ ...f.receipt, source: old }, f.state, 'task', old)).toThrow();
});
it.each(['capability', 'template', 'raw', 'no-dependency'])('SDK rejects %s before transport', async mode => {
  const f = fixture(), client = new RustSidecarClient({ executablePath: '/unused-fixture' });
  vi.spyOn(client, 'status', 'get').mockReturnValue({ state: 'ready', capabilities: mode === 'capability' ? [] : ['agent.recovery-input-reference.v1'] });
  const request = vi.spyOn(client, 'request');
  if (mode === 'template') f.reentry.objective = `Buy ${ref}`;
  if (mode === 'raw') f.reentry.objective = 'Find raw-secret and raw-secret';
  if (mode === 'no-dependency') f.entry.needs_user_input = false;
  await expect(client.admitOperationalRecovery('profile', f.entry, f.target, false, undefined, f.reentry)).rejects.toThrow(/input references/);
  expect(request).not.toHaveBeenCalled();
});
it('copies reference input into the attempt before an asynchronous admission and keeps metadata-only retry identity', async () => {
  const f = fixture(), client = new RustSidecarClient({ executablePath: '/unused-fixture' });
  (client as any).child = {};
  vi.spyOn(client, 'status', 'get').mockReturnValue({ state: 'ready', capabilities: ['profile.operational-recovery-abandon.v1', 'agent.operational-recovery-attempt-id.v1', 'agent.recovery-input-reference.v1'] });
  const request = vi.spyOn(client, 'request').mockImplementation(async (_type, payload: any) => ({ type: 'agent_recovery_admitted', payload: { state: f.state, receipt: { ...f.receipt, source: structuredClone(payload.admission) } } }));
  const original = f.reentry.objective;
  const handle = client.createOperationalRecoveryAttempt('profile', f.entry, f.target, false, f.reentry);
  f.reentry.objective = 'Changed by caller';
  const accepted = await client.admitOperationalRecoveryAttempt(handle);
  expect(accepted.source.reentry?.objective).toBe(original);
  expect((request.mock.calls[0][1] as any).admission.reentry.objective).toBe(original);
});

it('requires the authoritative assessment context to use the exact restored objective', () => {
  const f = fixture();
  const receipt = { ...f.receipt, schema_version: 1 as const, prior_stage: 'planning' as const };
  const binding = { schema_version: 1 as const, window_id: 'window', objective_revision: 2, claimed_revision: 5, claimed_sha256: 'b'.repeat(64) };
  const known = { operation: 'agent_observe', task_id: 'task', profile_id: 'profile', tab_id: 'tab', objective_revision: 2, observation_generation: 4, observation_fingerprint: 'c'.repeat(64), action_id: null, action_generation: null };
  const context = { schema_version: 1, binding, task_id: 'task', objective: f.reentry.objective, needs_user_input: false, generation: 4, observation_fingerprint: 'c'.repeat(64), historical_expectation: null, historical_expectation_sha256: null, historical_before_available: false, awaiting_historical_effect: false };
  expect(validateRecoveryAssessmentContext(context, receipt, known, binding).objective).toBe(f.reentry.objective);
  expect(() => validateRecoveryAssessmentContext({ ...context, objective: 'Different public goal' }, receipt, known, binding)).toThrow();
});

import { expect, it, vi } from 'vitest';
import { parseRecoveryInputCatalog } from '../core/operational_recovery_inputs';
import { RustSidecarClient } from '../core/rust_sidecar_client';
function fixture() {
  const entry = { task_id: 'task', objective_revision: 2, revision: 4, record_sha256: 'a'.repeat(64), objective: 'Inspect public receipt', needs_user_input: true,
    stage: 'planning' as const, disposition: 'suspended' as const, budget: { action_used: 1, action_limit: 40, planning_used: 3, planning_limit: 32 }, active_owner: false };
  const selection = { profile_id: 'profile', task_id: entry.task_id, objective_revision: 2, revision: 4, record_sha256: entry.record_sha256 };
  const inputs = { schema_version: 1 as const, selection, availability: 'available' as const, fields: [
    { id: 'objective', text: entry.objective, needs_user_input: false }, { id: 'strategy', text: 'Submit [redacted] after consent', needs_user_input: true },
    { id: 'pending_expectation', text: 'Public receipt appears', needs_user_input: false },
    { id: 'attempt:action-1:hypothesis', text: '', needs_user_input: false }, { id: 'attempt:action-1:expected_effect', text: 'Receipt', needs_user_input: false }, { id: 'attempt:action-1:strategy', text: 'Inspect', needs_user_input: false },
    { id: 'next_requirement:missing_delivery', text: 'Need [redacted]', needs_user_input: true }, { id: 'next_requirement:next_step', text: 'Ask for the missing value', needs_user_input: false },
  ] };
  const client = new RustSidecarClient({ executablePath: '/unused-fixture-sidecar' }); vi.spyOn(client, 'status', 'get').mockReturnValue({ state: 'ready', capabilities: ['profile.operational-recovery-inputs.v1'] });
  const request = vi.spyOn(client, 'request').mockResolvedValue({ type: 'operational_recovery_inputs', payload: { inputs } });
  return { entry, selection, inputs, client: client as RustSidecarClient, request };
}
it('reads complete typed templates from an exact source without admission and returns detached data', async () => {
  const f = fixture(), result = await f.client.getOperationalRecoveryInputs('profile', f.entry);
  expect(f.request).toHaveBeenCalledWith('operational_recovery_inputs', { selection: f.selection }, 10000);
  expect(result.fields).toHaveLength(8); f.inputs.fields[1].text = 'changed'; expect(result.fields[1].text).toBe('Submit [redacted] after consent');
});
it('keeps legacy coverage unknown instead of pretending that no field needs input', () => {
  const f = fixture(); expect(parseRecoveryInputCatalog({ ...f.inputs, availability: 'legacy_coverage_unavailable', fields: [] }, 'profile', f.entry).fields).toEqual([]);
});
it.each(['profile_id','task_id','objective_revision','revision','record_sha256'])('rejects mismatched source %s', async key => {
  const f = fixture(); (f.inputs.selection as any)[key] = key.endsWith('revision') ? 99 : 'foreign';
  await expect(f.client.getOperationalRecoveryInputs('profile', f.entry)).rejects.toThrow(/Invalid/);
});
it.each(['duplicate','order','missing-attempt-part','unknown-field','private-reference','utf8-limit','nul','missing-flag','empty-strategy','extra-envelope','extra-selection','legacy-with-fields','objective-changed','wrong-needed'])('rejects malformed or weakened templates: %s', mode => {
  const f = fixture(), value: any = structuredClone(f.inputs);
  if(mode==='duplicate')value.fields[2]=value.fields[1];
  if(mode==='order')value.fields.reverse();
  if(mode==='missing-attempt-part')value.fields.splice(4,1);
  if(mode==='unknown-field')value.fields[2].id='permission';
  if(mode==='private-reference')value.fields[1].text='[private-input:v1:'+'a'.repeat(32)+']';
  if(mode==='utf8-limit')value.fields[1].text='é'.repeat(9000);
  if(mode==='nul')value.fields[1].text='a\0b';
  if(mode==='missing-flag')delete value.fields[1].needs_user_input;
  if(mode==='empty-strategy')value.fields[1].text='';
  if(mode==='extra-envelope')value.resume=true;
  if(mode==='extra-selection')value.selection.target='other';
  if(mode==='legacy-with-fields')value.availability='legacy_coverage_unavailable';
  if(mode==='objective-changed')value.fields[0].text='Other goal';
  if(mode==='wrong-needed')value.fields.forEach((field:any)=>field.needs_user_input=false);
  expect(()=>parseRecoveryInputCatalog(value,'profile',f.entry)).toThrow(/Invalid/);
});
it.each(['missing-capability','bad-profile','active-owner'])('refuses %s before any RPC', async mode => {
  const f = fixture(); if(mode==='missing-capability')(f.client as any).status.capabilities=[]; if(mode==='active-owner')f.entry.active_owner=true;
  await expect(f.client.getOperationalRecoveryInputs(mode==='bad-profile'?'../other':'profile',f.entry)).rejects.toThrow();expect(f.request).not.toHaveBeenCalled();
});
it('binds the source before asynchronous I/O and does not follow caller mutation', async () => {
  const f = fixture(); let release!:()=>void; f.request.mockImplementationOnce(async()=>{await new Promise<void>(resolve=>release=resolve);return {type:'operational_recovery_inputs',payload:{inputs:f.inputs}};});
  const pending=f.client.getOperationalRecoveryInputs('profile',f.entry); f.entry.revision=99;release();expect((await pending).selection.revision).toBe(4);
});
it.each(['type','payload-extra','payload-missing','unavailable'])('rejects invalid response wrapper %s without converting failure to no missing inputs', async mode => {
  const f = fixture();
  const response: any = { type: 'operational_recovery_inputs', payload: { inputs: f.inputs } };
  if(mode==='type')response.type='operational_recovery_catalog';
  if(mode==='payload-extra')response.payload.resume=true;
  if(mode==='payload-missing')response.payload={};
  if(mode==='unavailable')response.payload.inputs.availability='unknown';
  f.request.mockResolvedValueOnce(response);await expect(f.client.getOperationalRecoveryInputs('profile',f.entry)).rejects.toThrow();
});

import { expect, it, vi } from 'vitest';
import { RustSidecarClient } from '../core/rust_sidecar_client';
import { isRecoveryReentryReferences, sameRecoveryAdmission, validateRecoveryAdmissionReply, validateRecoveryAbandonReceipt } from '../core/operational_recovery';
import { recoveryReentryMatchesCatalog } from '../core/operational_recovery_inputs';
import { validateRecoveryAssessmentContext, historicalExpectationDigest } from '../core/operational_recovery_assessment';
const ref = `[private-input:v1:${'a'.repeat(32)}]`;
function fixture() {
  const entry={task_id:'task',objective_revision:2,revision:4,record_sha256:'a'.repeat(64),objective:'Inspect public receipt',needs_user_input:true,stage:'planning' as const,disposition:'suspended' as const,budget:{action_used:1,action_limit:40,planning_used:3,planning_limit:32},active_owner:false};
  const target={profile_id:'profile',tab_id:'tab',window_id:'window'};
  const catalog={schema_version:1 as const,selection:{profile_id:'profile',task_id:'task',objective_revision:2,revision:4,record_sha256:entry.record_sha256},availability:'available' as const,fields:[{id:'objective',text:entry.objective,needs_user_input:false},{id:'strategy',text:'Use [redacted] without submitting',needs_user_input:true}]};
  const reentry={objective:entry.objective,fields:[{id:'objective',text:entry.objective},{id:'strategy',text:`Use ${ref} without submitting`}]};
  const request={profile_id:'profile',objective_revision:2,revision:4,record_sha256:entry.record_sha256,target,cloud_enabled:false,decision:'recover' as const,expected_budget:entry.budget,expected_stage:entry.stage,expected_missing_input:true,reentry};
  const receipt={schema_version:1 as const,task_id:'task',source:structuredClone(request),claimed_revision:5,claimed_sha256:'b'.repeat(64),prior_stage:entry.stage,observation_floor:3,needs_user_input:false,budget:entry.budget};
  const state={task_id:'task',status:'Suspended',step_count:1,active_url:'',last_action:null};
  const client=new RustSidecarClient({executablePath:'/unused-fixture'}), status={state:'ready' as const,capabilities:['profile.operational-recovery-inputs.v1','agent.recovery-input-fields.v1','profile.operational-recovery-abandon.v1','agent.operational-recovery-attempt-id.v1']};
  (client as any).child={};vi.spyOn(client,'status','get').mockImplementation(()=>status);
  const rpc=vi.spyOn(client,'request').mockImplementation(async(type,payload:any)=>type==='operational_recovery_inputs'?{type:'operational_recovery_inputs',payload:{inputs:catalog}}:{type:'agent_recovery_admitted',payload:{receipt:{...receipt,source:structuredClone(payload.admission)},state}});
  return {entry,target,catalog,reentry,request,receipt,state,client,status,rpc};
}
it('negotiates full fields over a detached exact catalog and supports a public objective', async()=>{
  const f=fixture();const loaded=await f.client.getOperationalRecoveryInputs('profile',f.entry);loaded.fields[1].text='Caller mutation';f.catalog.fields[1].text='Transport fixture mutation';
  const handle=f.client.createOperationalRecoveryAttempt('profile',f.entry,f.target,false,f.reentry);f.reentry.fields[1].text='Caller mutation';
  const receipt=await f.client.admitOperationalRecoveryAttempt(handle);expect(receipt.source.reentry?.fields?.[1].text).toBe(`Use ${ref} without submitting`);
  expect(f.rpc.mock.calls.map(([type])=>type)).toEqual(['operational_recovery_inputs','agent_recovery_admit']);
});
it.each(['capability','no-catalog','stale','legacy','wrong-public','raw','missing','order','unfilled','extra-field','malformed','sparse'])('refuses %s before admission transport',async mode=>{
  const f=fixture();if(mode!=='no-catalog')await f.client.getOperationalRecoveryInputs('profile',f.entry);f.rpc.mockClear();
  if(mode==='capability')f.status.capabilities=f.status.capabilities.filter(cap=>cap!=='agent.recovery-input-fields.v1');
  if(mode==='stale')f.entry.revision++;
  if(mode==='legacy'){(f.client as any).recoveryInputCatalogs.values().next().value.availability='legacy_coverage_unavailable';(f.client as any).recoveryInputCatalogs.values().next().value.fields=[];}
  if(mode==='wrong-public')f.reentry.fields[0].text=f.reentry.objective='Different goal';
  if(mode==='raw')f.reentry.fields[1].text='Use RAW_VALUE without submitting';
  if(mode==='missing')f.reentry.fields.pop();
  if(mode==='order')f.reentry.fields.reverse();
  if(mode==='unfilled')f.reentry.fields[1].text=`Use [redacted]${ref} without submitting`;
  if(mode==='extra-field')(f.reentry.fields[1] as any).approved=true;
  if(mode==='malformed')f.reentry.fields[1].text='Use [private-input:v1:bad] without submitting';
  if(mode==='sparse')f.reentry.fields=new Array(2);
  await expect(f.client.admitOperationalRecovery('profile',f.entry,f.target,false,undefined,f.reentry)).rejects.toThrow();expect(f.rpc).not.toHaveBeenCalled();
});
it.each(['ref','id','omit','order','v1'])('binds every receipt/retirement field and rejects %s substitution',mode=>{
  const f=fixture(),other:any=structuredClone(f.receipt);
  if(mode==='ref')other.source.reentry.fields[1].text=`Use [private-input:v1:${'c'.repeat(32)}] without submitting`;
  if(mode==='id')other.source.reentry.fields[1].id='pending_expectation';
  if(mode==='omit')other.source.reentry.fields.pop();
  if(mode==='order')other.source.reentry.fields.reverse();
  if(mode==='v1')delete other.source.reentry.fields;
  expect(sameRecoveryAdmission(f.request,other.source)).toBe(false);expect(()=>validateRecoveryAdmissionReply(other,f.state,'task',f.request)).toThrow();
  expect(()=>validateRecoveryAbandonReceipt({schema_version:1,task_id:'task',admission:other.source,stage:'admitted',revision:5,record_sha256:'b'.repeat(64)},'task',f.request)).toThrow();
});
it('requires exact full fields in the authoritative assessment context',()=>{
  const f=fixture(),binding={schema_version:1 as const,window_id:'window',objective_revision:2,claimed_revision:5,claimed_sha256:'b'.repeat(64)},known={task_id:'task',objective_revision:2,observation_generation:4,observation_fingerprint:'c'.repeat(64)} as any;
  const context:any={schema_version:1,binding,task_id:'task',objective:f.entry.objective,needs_user_input:false,generation:4,observation_fingerprint:known.observation_fingerprint,historical_expectation:null,historical_expectation_sha256:null,historical_before_available:false,awaiting_historical_effect:false,restored_fields:structuredClone(f.reentry.fields)};
  expect(validateRecoveryAssessmentContext(context,f.receipt,known,binding).restored_fields).toEqual(f.reentry.fields);
  for(const fields of [undefined,[],[null],structuredClone(f.reentry.fields).reverse()])expect(()=>validateRecoveryAssessmentContext({...context,restored_fields:fields},f.receipt,known,binding)).toThrow(/Invalid/);
  context.restored_fields[1].text='Changed';expect(()=>validateRecoveryAssessmentContext(context,f.receipt,known,binding)).toThrow(/Invalid/);
});
it.each(['connection','epoch','capability'])('does not recache a late catalog after %s invalidation',async mode=>{
  const f=fixture();let release!:(value:any)=>void;f.rpc.mockImplementationOnce(()=>new Promise(resolve=>release=resolve));
  const pending=f.client.getOperationalRecoveryInputs('profile',f.entry);
  if(mode==='connection')(f.client as any).child={};if(mode==='epoch')(f.client as any).recoveryInputCatalogEpoch++;if(mode==='capability')f.status.capabilities=[];
  release({type:'operational_recovery_inputs',payload:{inputs:f.catalog}});await expect(pending).rejects.toThrow(/scope changed/);expect((f.client as any).recoveryInputCatalogs.size).toBe(0);
});
it('bounds the catalog cache and retires only the released profile',async()=>{
  const f=fixture();
  for(let n=0;n<34;n++){const entry={...f.entry,task_id:`task-${n}`};const catalog={...f.catalog,selection:{...f.catalog.selection,task_id:entry.task_id}};f.rpc.mockResolvedValueOnce({type:'operational_recovery_inputs',payload:{inputs:catalog}});await f.client.getOperationalRecoveryInputs('profile',entry);}
  expect((f.client as any).recoveryInputCatalogs.size).toBe(32);(f.client as any).forgetReleasedStorage({kind:'normal',profile_id:'other'});expect((f.client as any).recoveryInputCatalogs.size).toBe(32);
  (f.client as any).forgetReleasedStorage({kind:'normal',profile_id:'profile'});expect((f.client as any).recoveryInputCatalogs.size).toBe(0);
});
it('validates adjacent slots and public Unicode without accepting partial or literal replacement',()=>{
  const f=fixture();f.catalog.fields[1].text='é[redacted][redacted]🧭';f.reentry.fields[1].text=`é${ref}${ref}🧭`;
  expect(recoveryReentryMatchesCatalog('profile',f.entry,f.reentry,f.catalog)).toBe(true);f.reentry.fields[1].text=`é${ref}[redacted]🧭`;expect(recoveryReentryMatchesCatalog('profile',f.entry,f.reentry,f.catalog)).toBe(false);
  expect(isRecoveryReentryReferences({objective:'Public',fields:new Array(2)})).toBe(false);
});
it('does not treat the old input capability as support for full-field raw requests',async()=>{
  const f=fixture();f.rpc.mockRestore();const write=vi.fn();(f.client as any).child={stdin:{writable:true,write}};f.status.capabilities=['agent.operational-recovery-admission.v1','agent.operation-ack.v1','agent.recovery-input-reference.v1'];
  await expect(f.client.request('agent_recovery_admit',{task_id:'task',admission:f.request})).rejects.toThrow(/unsupported recovery admission/);expect(write).not.toHaveBeenCalled();
});
it('rejects altered full-field owner receipts before gated release transport',async()=>{
  const f=fixture();(f.client as any).recoveryAdmissions.set('task',f.receipt);const changed=structuredClone(f.receipt);changed.source.reentry.fields[1].text=`Use [private-input:v1:${'b'.repeat(32)}] without submitting`;
  expect((f.client as any).gatedReleaseIsCurrent(f.receipt)).toBe(true);expect((f.client as any).gatedReleaseIsCurrent(changed)).toBe(false);
  await expect(f.client.releaseOperationalRecovery(changed)).rejects.toThrow(/original accepted/);expect(f.rpc).not.toHaveBeenCalled();
});
it('binds a historical expectation to its exact restored field, beyond its digest',async()=>{
  const f=fixture();
  f.reentry.fields.push({id:'pending_expectation',text:`Receipt ${ref}`});f.receipt.source.reentry=structuredClone(f.reentry);(f.receipt as any).prior_stage='authorized';
  const binding={schema_version:1 as const,window_id:'window',objective_revision:2,claimed_revision:5,claimed_sha256:'b'.repeat(64)},known={task_id:'task',objective_revision:2,observation_generation:4,observation_fingerprint:'c'.repeat(64)} as any;
  const e={task_id:'task',objective_revision:2,action_id:'action',observation_generation:1,observation_fingerprint:'d'.repeat(64),expected_effect:`Receipt ${ref}`,required_evidence:['page_observation']};
  const context={schema_version:1,binding,task_id:'task',objective:f.entry.objective,needs_user_input:false,generation:4,observation_fingerprint:known.observation_fingerprint,historical_expectation:e,historical_expectation_sha256:historicalExpectationDigest(e),historical_before_available:false,awaiting_historical_effect:true,restored_fields:structuredClone(f.reentry.fields)};
  expect(validateRecoveryAssessmentContext(context,f.receipt,known,binding).historical_expectation?.expected_effect).toBe(e.expected_effect);
  const changed={...e,expected_effect:'Other historical expectation'};expect(()=>validateRecoveryAssessmentContext({...context,historical_expectation:changed,historical_expectation_sha256:historicalExpectationDigest(changed)},f.receipt,known,binding)).toThrow(/Invalid/);
});
it('preserves a restored context up to the native 16KiB field budget',()=>{
  const f=fixture(),objective='é'.repeat(4096);f.receipt.source.reentry.objective=objective;f.receipt.source.reentry.fields[0].text=objective;
  const binding={schema_version:1 as const,window_id:'window',objective_revision:2,claimed_revision:5,claimed_sha256:'b'.repeat(64)},known={task_id:'task',objective_revision:2,observation_generation:4,observation_fingerprint:'c'.repeat(64)} as any;
  const context={schema_version:1,binding,task_id:'task',objective,needs_user_input:false,generation:4,observation_fingerprint:known.observation_fingerprint,historical_expectation:null,historical_expectation_sha256:null,historical_before_available:false,awaiting_historical_effect:false,restored_fields:structuredClone(f.receipt.source.reentry.fields)};
  expect(validateRecoveryAssessmentContext(context,f.receipt,known,binding).objective).toBe(objective);
});

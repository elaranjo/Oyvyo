import { EventEmitter } from 'node:events';
import { beforeEach,describe,expect,it,vi } from 'vitest';
const handlers=vi.hoisted(()=>new Map<string,any>());
vi.mock('electron',()=>({ipcMain:{handle:(name:string,handler:any)=>handlers.set(name,handler)}}));
import { registerOperationalRecoveryIpc } from '../main/operational_recovery_ipc';
import { windowContextRegistry } from '../profiles/window_context_registry';
let nextId=300;
function fixture(partition='persist:profile-profile',recover?:any){
 const id=++nextId,frame:any={parent:null,isDestroyed:()=>false},sender:any=Object.assign(new EventEmitter(),{id,mainFrame:frame,isDestroyed:()=>false});
 const context:any={id:'profile',partition,status:'active',name:'Profile',isDefault:true},window:any=Object.assign(new EventEmitter(),{id,webContents:sender,isDestroyed:()=>false});
 windowContextRegistry.bindWindow(window,context);windowContextRegistry.activateWindow(window,context);
 const event={sender,senderFrame:frame},catalog={schema_version:1 as const,profile_id:'profile',entries:[{task_id:'task',objective_revision:1,revision:2,record_sha256:'a'.repeat(64),objective:'Public task',needs_user_input:false,stage:'planning' as const,disposition:'suspended' as const,budget:{action_used:1,action_limit:4,planning_used:2,planning_limit:32},active_owner:false}]};
 const sidecar:any={status:{state:'ready'},listOperationalRecovery:vi.fn(async()=>structuredClone(catalog))};let available=sidecar;
 registerOperationalRecoveryIpc(()=>available,()=>({profile_id:'profile',window_id:`window-${id}`,tab_id:'tab',origin:'https://example.test'}),recover);
 const call=(payload?:unknown,caller=event)=>handlers.get('agent-operational-recovery-list')(caller,payload);
 return{window,context,sender,event,frame,sidecar,catalog,call,setAvailable:(s:any)=>available=s};
}
beforeEach(()=>{handlers.clear();windowContextRegistry.clear();});
describe('trusted-shell operational recovery catalog',()=>{
 it('derives profile from registered caller and returns an advisory snapshot',async()=>{const f=fixture(),result=await f.call();expect(result).toMatchObject({success:true,profileId:'profile',availability:'available',entries:[{task_id:'task'}],destination:{tab_id:'tab',origin:'https://example.test'}});expect(f.sidecar.listOperationalRecovery).toHaveBeenCalledWith('profile');result.entries[0].objective='changed';expect(f.catalog.entries[0].objective).toBe('Public task');});
 it.each([{}, {profile_id:'other'}, {path:'../profile'}, {task_id:'task'}])('rejects renderer scope payload %j before query',async payload=>{const f=fixture();expect(await f.call(payload)).toMatchObject({success:false,error:'invalid_argument'});expect(f.sidecar.listOperationalRecovery).not.toHaveBeenCalled();});
 it('never queries normal journals from a private context',async()=>{const f=fixture('private:session');expect(await f.call()).toMatchObject({success:true,availability:'private_context',entries:[],destination:null});expect(f.sidecar.listOperationalRecovery).not.toHaveBeenCalled();});
 it.each(['subframe','page','closed'])('refuses %s caller before query',async mutation=>{const f=fixture();if(mutation==='subframe')f.frame.parent={};if(mutation==='page')f.event.sender={...f.sender,id:99999} as any;if(mutation==='closed')windowContextRegistry.beginWindowClose(f.window);expect((await f.call()).success).toBe(false);expect(f.sidecar.listOperationalRecovery).not.toHaveBeenCalled();});
 it.each(['profile','lifecycle','sidecar'])('discards a delayed result after %s changes',async mutation=>{const f=fixture();let resolve!:(v:any)=>void;f.sidecar.listOperationalRecovery.mockImplementation(()=>new Promise(r=>resolve=r));const pending=f.call();if(mutation==='profile')windowContextRegistry.bindWindow(f.window,{...f.context,id:'other',partition:'persist:profile-other'});if(mutation==='lifecycle'){windowContextRegistry.beginWindowClose(f.window);windowContextRegistry.cancelWindowClose(f.window);}if(mutation==='sidecar')f.setAvailable(null);resolve(f.catalog);expect((await pending).success).toBe(false);});
 it.each(['corrupt','wrong-profile','offline'])('does not turn %s into an empty catalog',async mutation=>{const f=fixture();if(mutation==='corrupt')f.sidecar.listOperationalRecovery.mockRejectedValue(new Error('Corrupt journal'));if(mutation==='wrong-profile')f.sidecar.listOperationalRecovery.mockResolvedValue({...f.catalog,profile_id:'other'});if(mutation==='offline')f.sidecar.status.state='error';expect(await f.call()).toMatchObject({success:false,error:'recovery_catalog_unavailable'});});
});

describe('explicit suspended task discard',()=>{
 const discard=(f:ReturnType<typeof fixture>,payload:unknown={taskId:'task',revision:2,recordSha256:'a'.repeat(64)},event=f.event)=>handlers.get('agent-operational-recovery-discard')(event,payload);
 function enableDiscard(f:ReturnType<typeof fixture>){
  f.sidecar.status.capabilities=['profile.operational-recovery-discard.v1'];
  f.sidecar.discardOperationalRecovery=vi.fn(async()=>{});
 }
 it('rechecks the selected suspended checkpoint and discards only its current profile/revision/hash',async()=>{
  const f=fixture();enableDiscard(f);
  expect(await discard(f)).toEqual({success:true,profileId:'profile',partition:'persist:profile-profile'});
  expect(f.sidecar.listOperationalRecovery).toHaveBeenCalledWith('profile');
  expect(f.sidecar.discardOperationalRecovery).toHaveBeenCalledWith('profile',f.catalog.entries[0]);
 });
 it.each(['active-owner','changed-revision','changed-hash','wrong-profile','terminal','private','unsupported'])('rejects %s before checkpoint deletion',async mode=>{
  const f=fixture();enableDiscard(f);
  if(mode==='active-owner')f.catalog.entries[0].active_owner=true;
  if(mode==='changed-revision')f.catalog.entries[0].revision++;
  if(mode==='changed-hash')f.catalog.entries[0].record_sha256='b'.repeat(64);
  if(mode==='wrong-profile')f.catalog.profile_id='other';
  if(mode==='terminal')f.catalog.entries[0].disposition='completed' as any;
  if(mode==='private')f.context.partition='private:session';
  if(mode==='unsupported')f.sidecar.status.capabilities=[];
  expect((await discard(f)).success).toBe(false);
  expect(f.sidecar.discardOperationalRecovery).not.toHaveBeenCalled();
 });
});


describe('explicit recovery selection at the profile boundary',()=>{
 const reference={taskId:'task',revision:2,recordSha256:'a'.repeat(64)};
 const resume=(f:ReturnType<typeof fixture>,payload:unknown=reference,event=f.event)=>handlers.get('agent-operational-recovery-resume')(event,payload);
 it('reloads the catalog and passes only its current entry and trusted physical owner to the controller',async()=>{
  const recover=vi.fn(async(context,entry,owner,current)=>{expect(current()).toBe(true);return {success:true};});const f=fixture(undefined,recover);
  expect(await resume(f)).toEqual({success:true});expect(f.sidecar.listOperationalRecovery).toHaveBeenCalledWith('profile');
  expect(recover).toHaveBeenCalledWith(f.context,f.catalog.entries[0],f.window,expect.any(Function));
 });
 it.each([null,{}, {...reference,profileId:'other'},{...reference,revision:0},{...reference,recordSha256:'bad'},{...reference,taskId:'../task'}])('rejects malformed or scope-forging selection %j',async payload=>{
  const recover=vi.fn();const f=fixture(undefined,recover);expect((await resume(f,payload)).success).toBe(false);expect(recover).not.toHaveBeenCalled();expect(f.sidecar.listOperationalRecovery).not.toHaveBeenCalled();
 });
 it.each(['stale','busy','missing','private','subframe','offline','lifecycle'])('does not dispatch recovery for %s',async mode=>{
  const recover=vi.fn();const f=fixture(mode==='private'?'private:session':undefined,recover);
  if(mode==='busy')f.catalog.entries[0].active_owner=true;
  if(mode==='missing')f.catalog.entries[0].needs_user_input=true;
  if(mode==='offline')f.sidecar.status.state='error';
  if(mode==='lifecycle')f.sidecar.listOperationalRecovery.mockImplementation(async()=>{windowContextRegistry.beginWindowClose(f.window);windowContextRegistry.cancelWindowClose(f.window);return f.catalog;});
  const result=await resume(f,mode==='stale'?{...reference,revision:3}:reference,mode==='subframe'?{...f.event,senderFrame:{parent:f.frame,isDestroyed:()=>false}}:f.event);
  expect(result.success).toBe(false);expect(recover).not.toHaveBeenCalled();
  if(mode==='private')expect(f.sidecar.listOperationalRecovery).not.toHaveBeenCalled();
 });
});

describe('explicit private re-entry at the shell boundary',()=>{
 const secret='IPC_PRIVATE_RECOVERY_VALUE';
 const setup=(recover?:any)=>{
  const f=fixture(undefined,recover??vi.fn(async()=>({success:true})));
  f.catalog.entries[0].objective='Find [redacted]';f.catalog.entries[0].needs_user_input=true;
  f.sidecar.status.capabilities=['agent.recovery-input-reference.v1','agent.private-input.v1','profile.recovered-delivery-release.v1','profile.operational-recovery-abandon.v1','agent.operational-recovery-attempt-id.v1'];
  const payload={taskId:'task',revision:2,recordSha256:'a'.repeat(64),values:[secret],destination:{profile_id:'profile',window_id:`window-${f.window.id}`,tab_id:'tab',origin:'https://example.test'}};
  const reenter=(p:unknown=payload,event=f.event)=>handlers.get('agent-operational-recovery-reenter')(event,p);
  return {...f,payload,reenter};
 };
 it('reloads the exact source and physical destination, copies values and clears transit arrays without echoing them',async()=>{
  let captured:string[]=[];const recover=vi.fn(async(_context,_entry,_owner,current,input)=>{expect(current()).toBe(true);captured=[...input.values];return {success:true};});
  const f=setup(recover),result=await f.reenter();
  expect(captured).toEqual([secret]);expect(f.payload.values).toEqual(['']);expect(recover.mock.calls[0][4].values).toEqual(['']);
  expect(JSON.stringify(result)).not.toContain(secret);expect(result).toEqual({success:true});
 });
 it.each(['stale','owned','private','capability','origin','tab','profile','slots','no-dependency','lifecycle'])('refuses %s before invoking the re-entry controller',async mode=>{
  const recover=vi.fn();const f=setup(recover);
  if(mode==='stale')f.payload.revision++;
  if(mode==='owned')f.catalog.entries[0].active_owner=true;
  if(mode==='private'){f.context.partition='private:session';f.context.status='active';windowContextRegistry.bindWindow(f.window,f.context);}
  if(mode==='capability')f.sidecar.status.capabilities=[];
  if(mode==='origin')f.payload.destination.origin='https://foreign.test';
  if(mode==='tab')f.payload.destination.tab_id='other-tab';
  if(mode==='profile')f.payload.destination.profile_id='other-profile';
  if(mode==='slots')f.payload.values.push(secret);
  if(mode==='no-dependency')f.catalog.entries[0].needs_user_input=false;
  if(mode==='lifecycle')f.sidecar.listOperationalRecovery.mockImplementation(async()=>{windowContextRegistry.beginWindowClose(f.window);windowContextRegistry.cancelWindowClose(f.window);return f.catalog;});
  expect((await f.reenter()).success).toBe(false);expect(recover).not.toHaveBeenCalled();expect(f.payload.values.every(v=>v==='')).toBe(true);
 });
 it.each(['unknown','empty','oversized','destination-key','path-origin'])('rejects invalid %s without querying the journal or echoing values',async mode=>{
  const recover=vi.fn(),f=setup(recover),payload:any=f.payload;
  if(mode==='unknown')payload.command='click';
  if(mode==='empty')payload.values=[''];
  if(mode==='oversized')payload.values=['é'.repeat(4097)];
  if(mode==='destination-key')payload.destination.approved=true;
  if(mode==='path-origin')payload.destination.origin='https://example.test/path';
  const result=await f.reenter(payload);expect(result.success).toBe(false);expect(f.sidecar.listOperationalRecovery).not.toHaveBeenCalled();expect(recover).not.toHaveBeenCalled();expect(JSON.stringify(result)).not.toContain(secret);expect(payload.values.every((v:string)=>v==='')).toBe(true);
 });
 it('takes an immutable transit copy before asynchronous catalog readback',async()=>{
  let captured='';const recover=vi.fn(async(_c,_e,_w,_current,input)=>{captured=input.values[0];return{success:true};});const f=setup(recover);
  let resolve!:(v:unknown)=>void;f.sidecar.listOperationalRecovery.mockImplementation(()=>new Promise(r=>resolve=r));
  const pending=f.reenter();expect(f.payload.values).toEqual(['']);f.payload.values[0]='MUTATED_BY_CALLER';resolve(f.catalog);
  expect((await pending).success).toBe(true);expect(captured).toBe(secret);expect(f.payload.values).toEqual(['']);
 });
});

describe('complete-field recovery at the trusted shell boundary',()=>{
 function fieldsFixture(recover?:any){
  const f=fixture(undefined,recover??vi.fn(async()=>({success:true})));f.catalog.entries[0].needs_user_input=true;
  f.sidecar.status.capabilities=['agent.recovery-input-fields.v1','profile.operational-recovery-inputs.v1','agent.private-input.v1','profile.recovered-delivery-release.v1','profile.operational-recovery-abandon.v1','agent.operational-recovery-attempt-id.v1'];
  const reference={taskId:'task',revision:2,recordSha256:'a'.repeat(64)},inputs={schema_version:1,selection:{profile_id:'profile',task_id:'task',objective_revision:1,revision:2,record_sha256:'a'.repeat(64)},availability:'available',fields:[{id:'objective',text:'Public task',needs_user_input:false},{id:'strategy',text:'Use [redacted]',needs_user_input:true}]};
  f.sidecar.getOperationalRecoveryInputs=vi.fn(async()=>structuredClone(inputs));
  const destination={profile_id:'profile',window_id:`window-${f.window.id}`,tab_id:'tab',origin:'https://example.test'},payload={...reference,values:[],fields:[{id:'strategy',values:['BOUNDARY_FIELD_SECRET']}],destination};
  return{...f,reference,inputs,payload,read:(p:unknown=reference,event=f.event)=>handlers.get('agent-operational-recovery-inputs')(event,p),reenter:(p:unknown=payload,event=f.event)=>handlers.get('agent-operational-recovery-reenter')(event,p)};
 }
 it('returns sanitized exact fields and current physical destination without admission',async()=>{
  const f=fieldsFixture(),result=await f.read();expect(result).toEqual({success:true,profileId:'profile',partition:'persist:profile-profile',inputs:f.inputs,destination:f.payload.destination});expect(f.sidecar.getOperationalRecoveryInputs).toHaveBeenCalledWith('profile',f.catalog.entries[0]);
  expect((await f.call()).fieldReentryAvailable).toBe(true);expect((await f.call()).reentryAvailable).toBe(false);
 });
 it('passes copied current complete values to the controller and clears every transit array',async()=>{
  let captured:any;const recover=vi.fn(async(_c,_e,_w,current,input)=>{expect(current()).toBe(true);captured=structuredClone(input);return{success:true};});const f=fieldsFixture(recover),reply=await f.reenter();
  expect(reply).toEqual({success:true});expect(captured.fields).toEqual([{id:'strategy',values:['BOUNDARY_FIELD_SECRET']}]);expect(f.payload.fields[0].values).toEqual(['']);expect(recover.mock.calls[0][4].fields[0].values).toEqual(['']);expect(JSON.stringify(reply)).not.toContain('SECRET');
 });
 it.each(['capability','private','stale','owned','profile','subframe','lifecycle','sidecar','catalog-hash','catalog-error'])('rejects %s readonly field acquisition',async mode=>{
  const f=fieldsFixture();if(mode==='capability')f.sidecar.status.capabilities=[];if(mode==='private'){f.context.partition='private:session';windowContextRegistry.bindWindow(f.window,f.context);}
  if(mode==='stale')f.reference.revision++;if(mode==='owned')f.catalog.entries[0].active_owner=true;
  if(mode==='catalog-hash')f.inputs.selection.record_sha256='b'.repeat(64);if(mode==='catalog-error')f.sidecar.getOperationalRecoveryInputs.mockRejectedValue(new Error('fixture'));
  if(['profile','lifecycle','sidecar'].includes(mode))f.sidecar.getOperationalRecoveryInputs.mockImplementation(async()=>{if(mode==='profile')windowContextRegistry.bindWindow(f.window,{...f.context,id:'other',partition:'persist:profile-other'});if(mode==='lifecycle'){windowContextRegistry.beginWindowClose(f.window);windowContextRegistry.cancelWindowClose(f.window);}if(mode==='sidecar')f.setAvailable(null);return f.inputs;});
  expect((await f.read(undefined,mode==='subframe'?{...f.event,senderFrame:{parent:f.frame,isDestroyed:()=>false}}:f.event)).success).toBe(false);
 });
 it.each(['fields','public-id','order','slots','legacy','capability','source','destination'])('rejects %s complete reentry and clears values',async mode=>{
  const recover=vi.fn(),f=fieldsFixture(recover);if(mode==='fields')f.payload.fields=[];if(mode==='public-id')f.payload.fields[0].id='objective';
  if(mode==='order')f.payload.fields.push({id:'strategy',values:['EXTRA']});if(mode==='slots')f.payload.fields[0].values.push('EXTRA');if(mode==='legacy'){f.inputs.availability='legacy_coverage_unavailable';f.inputs.fields=[];}
  if(mode==='capability')f.sidecar.status.capabilities=['agent.recovery-input-reference.v1'];if(mode==='source')f.inputs.selection.revision++;if(mode==='destination')f.payload.destination.origin='https://other.test';
  expect((await f.reenter()).success).toBe(false);expect(recover).not.toHaveBeenCalled();expect(f.payload.fields.every(field=>field.values.every(value=>value===''))).toBe(true);
 });
});

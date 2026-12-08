import { parseRecoveryInputCatalog } from '../core/operational_recovery_inputs';
import { clearRecoveryReentry, recoveryFieldValuesMatchCatalog, RECOVERY_FIELD_CAPABILITIES, parseRecoveryReentryInput, sameRecoveryDestination, RECOVERY_INPUT_CAPABILITIES, type OperationalRecoveryReentryInput } from '../tools/operational_recovery_catalog';
import type { RustSidecarClient } from '../core/rust_sidecar_client';
import type { BrowserWindow } from 'electron';
import type { ProfileContext } from '../profiles/schemas';
import type { OperationalRecoveryDestination } from '../tools/operational_recovery_catalog';
import type { OperationalRecoveryListResponse } from '../tools/operational_recovery_catalog';
import { parseOperationalRecoveryCatalog, type OperationalRecoveryEntry } from '../core/operational_recovery';
import type { OperationalRecoveryResumeResponse } from '../tools/operational_recovery_catalog';
import { taskStorageForProfile } from '../core/operational_checkpoint';
import { profileIpcManager } from '../profiles/profile_ipc';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { resolveTrustedBrowserCaller,isTrustedBrowserCallerCurrent } from '../security/trusted_browser_caller';

/** Read-only shell endpoint. Profile/partition never come from renderer payload. */
export function registerOperationalRecoveryIpc(getSidecar:()=>Pick<RustSidecarClient,'listOperationalRecovery'|'status'> & Partial<Pick<RustSidecarClient,'getOperationalRecoveryInputs'|'discardOperationalRecovery'>>|null,inspectDestination?:(context:ProfileContext,owner:BrowserWindow,current:()=>boolean)=>OperationalRecoveryDestination|null,
  recover?:(context:ProfileContext,entry:OperationalRecoveryEntry,owner:BrowserWindow,current:()=>boolean,reentry?:OperationalRecoveryReentryInput)=>Promise<OperationalRecoveryResumeResponse>,
  discardAttachments?:(context:ProfileContext,taskId:string)=>Promise<void>):void {
  profileIpcManager.registerProfileScopedHandler<unknown,OperationalRecoveryListResponse>('agent-operational-recovery-list',async(context,payload,event,isCallerCurrent)=>{
    if(payload!==undefined&&payload!==null)return {success:false,error:'invalid_argument'};
    const caller=resolveTrustedBrowserCaller(event),lifecycle=caller&&windowContextRegistry.getWindowLifecycle(caller.window);
    const current=()=>Boolean(caller&&isCallerCurrent()&&isTrustedBrowserCallerCurrent(event,caller)&&context.status==='active'&&caller.context.id===context.id&&caller.context.partition===context.partition&&
      lifecycle?.state==='active'&&windowContextRegistry.getWindowLifecycle(caller.window)?.state==='active'&&windowContextRegistry.getWindowLifecycle(caller.window)?.revision===lifecycle.revision);
    if(!current())return {success:false,error:'unavailable'};
    try {
      const storage=taskStorageForProfile(context);
      if(storage.kind==='private')return {success:true,profileId:context.id,partition:context.partition,availability:'private_context',entries:[],destination:null};
      const sidecar=getSidecar();if(!sidecar||sidecar.status.state!=='ready')return {success:false,error:'recovery_catalog_unavailable'};
      const catalog=await sidecar.listOperationalRecovery(context.id);
      if(!current()||getSidecar()!==sidecar||sidecar.status.state!=='ready')return {success:false,error:'unavailable'};
      const checked=parseOperationalRecoveryCatalog(catalog,context.id);
      let destination:OperationalRecoveryDestination|null=null;try{destination=inspectDestination?.(context,caller!.window,current)??null;}catch{/* Catalog remains advisory when a physical destination is unavailable. */}
      if(!current())return {success:false,error:'unavailable'};
      return {success:true,profileId:context.id,partition:context.partition,availability:'available',fieldReentryAvailable:RECOVERY_FIELD_CAPABILITIES.every(cap=>sidecar.status.capabilities?.includes(cap))&&typeof sidecar.getOperationalRecoveryInputs==='function',reentryAvailable:RECOVERY_INPUT_CAPABILITIES.every(cap=>sidecar.status.capabilities?.includes(cap)),entries:checked.entries,destination};
    }catch{return {success:false,error:'recovery_catalog_unavailable'};}
  });
  profileIpcManager.registerProfileScopedHandler<unknown,{success:boolean;error?:string;profileId?:string;partition?:string}>('agent-operational-recovery-discard',async(context,payload,event,isCallerCurrent)=>{
    const p=payload as Record<string,unknown>;
    if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==3||!['taskId','revision','recordSha256'].every(k=>Object.hasOwn(p,k))||
      typeof p.taskId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(p.taskId)||!Number.isSafeInteger(p.revision)||(p.revision as number)<1||
      typeof p.recordSha256!=='string'||!/^[a-f0-9]{64}$/.test(p.recordSha256))return {success:false,error:'invalid_argument'};
    const caller=resolveTrustedBrowserCaller(event),lifecycle=caller&&windowContextRegistry.getWindowLifecycle(caller.window),sidecar=getSidecar();
    const current=()=>Boolean(caller&&isCallerCurrent()&&isTrustedBrowserCallerCurrent(event,caller)&&context.status==='active'&&caller.context.id===context.id&&
      caller.context.partition===context.partition&&lifecycle?.state==='active'&&windowContextRegistry.getWindowLifecycle(caller.window)?.state==='active'&&
      windowContextRegistry.getWindowLifecycle(caller.window)?.revision===lifecycle.revision&&getSidecar()===sidecar&&sidecar?.status.state==='ready');
    try{
      if(!current()||taskStorageForProfile(context).kind!=='normal'||!sidecar?.discardOperationalRecovery||!sidecar.status.capabilities.includes('profile.operational-recovery-discard.v1'))
        return {success:false,error:'recovery_discard_unavailable'};
      const catalog=parseOperationalRecoveryCatalog(await sidecar.listOperationalRecovery(context.id),context.id);
      if(!current())return {success:false,error:'unavailable'};
      const entry=catalog.entries.find(item=>item.task_id===p.taskId&&item.revision===p.revision&&item.record_sha256===p.recordSha256);
      if(!entry||entry.disposition!=='suspended'||entry.active_owner)return {success:false,error:'recovery_selection_stale'};
      await sidecar.discardOperationalRecovery(context.id,entry);
      await discardAttachments?.(context,entry.task_id);
      if(!current())return {success:false,error:'unavailable'};
      return {success:true,profileId:context.id,partition:context.partition};
    }catch{return {success:false,error:'recovery_discard_rejected'};}
  });
  profileIpcManager.registerProfileScopedHandler<unknown,import('../tools/operational_recovery_catalog').OperationalRecoveryInputsResponse>('agent-operational-recovery-inputs',async(context,payload,event,isCallerCurrent)=>{
    const p=payload as Record<string,unknown>;
    if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==3||!['taskId','revision','recordSha256'].every(k=>Object.hasOwn(p,k))||typeof p.taskId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(p.taskId)||!Number.isSafeInteger(p.revision)||(p.revision as number)<1||typeof p.recordSha256!=='string'||!/^[a-f0-9]{64}$/.test(p.recordSha256))return {success:false,error:'invalid_argument'};
    const caller=resolveTrustedBrowserCaller(event),lifecycle=caller&&windowContextRegistry.getWindowLifecycle(caller.window),sidecar=getSidecar();
    const current=()=>Boolean(caller&&isCallerCurrent()&&isTrustedBrowserCallerCurrent(event,caller)&&context.status==='active'&&caller.context.id===context.id&&caller.context.partition===context.partition&&lifecycle?.state==='active'&&windowContextRegistry.getWindowLifecycle(caller.window)?.state==='active'&&windowContextRegistry.getWindowLifecycle(caller.window)?.revision===lifecycle.revision&&getSidecar()===sidecar&&sidecar?.status.state==='ready');
    try{
      if(!current()||taskStorageForProfile(context).kind!=='normal'||!sidecar?.getOperationalRecoveryInputs||!RECOVERY_FIELD_CAPABILITIES.every(cap=>sidecar.status.capabilities?.includes(cap)))return {success:false,error:'recovery_input_unavailable'};
      const catalog=parseOperationalRecoveryCatalog(await sidecar.listOperationalRecovery(context.id),context.id);
      if(!current())return {success:false,error:'unavailable'};
      const entry=catalog.entries.find(e=>e.task_id===p.taskId&&e.revision===p.revision&&e.record_sha256===p.recordSha256);
      if(!entry||entry.active_owner||!entry.needs_user_input)return {success:false,error:'recovery_selection_stale'};
      const destination=inspectDestination?.(context,caller!.window,current);
      if(!destination)return {success:false,error:'recovery_destination_changed'};
      const inputs=parseRecoveryInputCatalog(await sidecar.getOperationalRecoveryInputs(context.id,entry),context.id,entry);
      const after=inspectDestination?.(context,caller!.window,current);
      if(!current()||!after||!sameRecoveryDestination(destination,after))return {success:false,error:'recovery_destination_changed'};
      return {success:true,profileId:context.id,partition:context.partition,inputs,destination};
    }catch{return {success:false,error:'recovery_input_unavailable'};}
  });
  if(recover) {
    const registerResume = (channel: string, withInput: boolean) => profileIpcManager.registerProfileScopedHandler<unknown,OperationalRecoveryResumeResponse>(channel,async(context,payload,event,isCallerCurrent)=>{
      if(!payload||typeof payload!=='object'||Array.isArray(payload))return {success:false,error:'invalid_argument'};
      const p=payload as Record<string,unknown>, fields=['taskId','revision','recordSha256',...(withInput?['values','destination',...(p.fields===undefined?[]:['fields'])]:[])];
      if(Object.keys(p).length!==fields.length||!fields.every(k=>Object.hasOwn(p,k))||typeof p.taskId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(p.taskId)||
        !Number.isSafeInteger(p.revision)||(p.revision as number)<1||typeof p.recordSha256!=='string'||!/^[a-f0-9]{64}$/.test(p.recordSha256)){if(withInput)clearRecoveryReentry(p);return {success:false,error:'invalid_argument'};}
      const reentry=withInput?parseRecoveryReentryInput({values:p.values,destination:p.destination,...(p.fields===undefined?{}:{fields:p.fields})}):undefined;
      if(withInput&&!reentry){clearRecoveryReentry(p);return {success:false,error:'invalid_argument'};}
      if(withInput)clearRecoveryReentry(p);
      const caller=resolveTrustedBrowserCaller(event),lifecycle=caller&&windowContextRegistry.getWindowLifecycle(caller.window),sidecar=getSidecar();
      const current=()=>Boolean(caller&&isCallerCurrent()&&isTrustedBrowserCallerCurrent(event,caller)&&context.status==='active'&&caller.context.id===context.id&&caller.context.partition===context.partition&&
        lifecycle?.state==='active'&&windowContextRegistry.getWindowLifecycle(caller.window)?.state==='active'&&windowContextRegistry.getWindowLifecycle(caller.window)?.revision===lifecycle.revision&&getSidecar()===sidecar&&sidecar?.status.state==='ready');
      try{
        if(!current()||taskStorageForProfile(context).kind!=='normal')return {success:false,error:'operational_recovery_unavailable'};
        if(reentry&&(reentry.destination.profile_id!==context.id||!(reentry.fields?RECOVERY_FIELD_CAPABILITIES:RECOVERY_INPUT_CAPABILITIES).every(cap=>sidecar!.status.capabilities?.includes(cap))))return {success:false,error:'recovery_input_unavailable'};
        const catalog=parseOperationalRecoveryCatalog(await sidecar!.listOperationalRecovery(context.id),context.id);
        if(!current())return {success:false,error:'operational_recovery_unavailable'};
        const entry=catalog.entries.find(e=>e.task_id===p.taskId&&e.revision===p.revision&&e.record_sha256===p.recordSha256);
        if(!entry||entry.active_owner)return {success:false,error:'recovery_selection_stale'};
        if(reentry){
          if(!entry.needs_user_input||!reentry.fields&&(entry.objective.match(/\[redacted\]/g)?.length??0)!==reentry.values.length)return {success:false,error:'recovery_input_required'};
          if(reentry.fields){
            if(!sidecar!.getOperationalRecoveryInputs)return {success:false,error:'recovery_input_unavailable'};
            const inputs=parseRecoveryInputCatalog(await sidecar!.getOperationalRecoveryInputs(context.id,entry),context.id,entry);
            if(!current()||!recoveryFieldValuesMatchCatalog(reentry.fields,inputs))return {success:false,error:'recovery_input_required'};
          }
          const destination=inspectDestination?.(context,caller!.window,current);
          if(!current()||!destination||!sameRecoveryDestination(destination,reentry.destination))return {success:false,error:'recovery_destination_changed'};
          return await recover(context,entry,caller!.window,current,reentry);
        }
        if(entry.needs_user_input)return {success:false,error:'recovery_input_required'};
        return await recover(context,entry,caller!.window,current);
      }catch{return {success:false,error:'operational_recovery_unavailable'};}
      finally{clearRecoveryReentry(reentry);if(withInput)clearRecoveryReentry(p);}
    });
    registerResume('agent-operational-recovery-resume',false);
    registerResume('agent-operational-recovery-reenter',true);
  }
}

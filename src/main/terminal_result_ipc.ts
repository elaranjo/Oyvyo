import type { BrowserWindow } from 'electron';
import type { ProfileContext } from '../profiles/schemas';
import type { TerminalContinuationStore } from './terminal_continuation_store';
import type { TerminalResultAcknowledgement } from '../tools/terminal_task_results';
import type { TerminalResultInbox } from './terminal_result_inbox';
import type { TerminalResultsResponse } from '../tools/terminal_task_results';
import { isTerminalResultAcknowledgement } from '../tools/terminal_task_results';
import { profileIpcManager } from '../profiles/profile_ipc';
import { resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';
import { windowContextRegistry } from '../profiles/window_context_registry';
/** No renderer-supplied profile, partition or destination is accepted. */
export function registerTerminalResultIpc(inbox:TerminalResultInbox, options: {
  continuations?: TerminalContinuationStore;
  continueTask?: (context:ProfileContext, reference:TerminalResultAcknowledgement, owner:BrowserWindow, current:()=>boolean)=>Promise<{success:boolean;error?:string}>;
} = {}):void{
  profileIpcManager.registerProfileScopedHandler<unknown,TerminalResultsResponse>('agent-terminal-results-list',async(context,payload,event,isCallerCurrent)=>{
    if(payload!==undefined&&payload!==null)return{success:false,error:'invalid_argument'};
    const caller=resolveTrustedBrowserCaller(event);
    if(!caller||windowContextRegistry.getWindowLifecycle(caller.window)?.state!=='active')return{success:false,error:'unavailable'};
    try{
      const result=await inbox.list(context);
      if(!isCallerCurrent()||windowContextRegistry.getWindowLifecycle(caller.window)?.state!=='active')return{success:false,error:'unavailable'};
      return{success:true,profileId:context.id,partition:context.partition,...result,
        ...(options.continuations ? {continuations:options.continuations.list(context)} : {})};
    }catch{return{success:false,error:'terminal_results_unavailable'};}
  });
  profileIpcManager.registerProfileScopedHandler<unknown,{success:boolean;error?:string}>('agent-terminal-result-continue',async(context,payload,event,isCallerCurrent)=>{
    if(!isTerminalResultAcknowledgement(payload))return{success:false,error:'invalid_argument'};
    const caller=resolveTrustedBrowserCaller(event);
    const current=()=>isCallerCurrent()&&Boolean(caller&&!caller.window.isDestroyed()&&windowContextRegistry.getWindowLifecycle(caller.window)?.state==='active');
    if(!caller||!current()||!options.continuations||!options.continueTask||!options.continuations.available(context,payload))return{success:false,error:'terminal_continuation_unavailable'};
    try{
      const result=await options.continueTask(context,structuredClone(payload),caller.window,current);
      return current()&&result.success?{success:true}:{success:false,error:'terminal_continuation_unavailable'};
    }catch{return{success:false,error:'terminal_continuation_unavailable'};}
  });
  profileIpcManager.registerProfileScopedHandler<unknown,{success:boolean;error?:string}>('agent-terminal-result-acknowledge',async(context,payload,event,isCallerCurrent)=>{
    if(!isTerminalResultAcknowledgement(payload))return{success:false,error:'invalid_argument'};
    const caller=resolveTrustedBrowserCaller(event);
    if(!caller||windowContextRegistry.getWindowLifecycle(caller.window)?.state!=='active')return{success:false,error:'unavailable'};
    try{
      await inbox.acknowledge(context,payload);
      return isCallerCurrent()&&windowContextRegistry.getWindowLifecycle(caller.window)?.state==='active'?{success:true}:{success:false,error:'unavailable'};
    }catch{return{success:false,error:'terminal_acknowledgement_unavailable'};}
  });
}

import {BoundedCapture,type CaptureLease} from '../core/bounded_capture';
import {agentShutdownBarrier,type AgentShutdownBarrier,type AgentTaskOwner} from '../main/agent_shutdown_barrier';

export interface NativeExportLease extends CaptureLease {current:()=>Promise<boolean>;beginNative:()=>void}
export type NativeExportResult<T>={status:'completed';value:T}|{status:'unavailable'}|{status:'retired';pending:boolean};
/** Retirement releases the caller, not the native owner. Keep its slot and
 * teardown lease until the actual operation and its staging cleanup settle. */
export class NativeExportCapture {
  private gates=new WeakMap<object,BoundedCapture>();
  constructor(private readonly barrier:AgentShutdownBarrier=agentShutdownBarrier){}
  isPending(target:object):boolean{return this.gates.get(target)?.isPending===true;}
  whenIdle(target:object):Promise<void>{return this.gates.get(target)?.whenIdle()??Promise.resolve();}
  private async check(read:()=>boolean|Promise<boolean>,signal:AbortSignal):Promise<boolean>{
    if(signal.aborted)return false;
    let timer:ReturnType<typeof setTimeout>|undefined,onAbort:(()=>void)|undefined;
    try{
      const retired=new Promise<false>(resolve=>{onAbort=()=>resolve(false);timer=setTimeout(onAbort,3000);signal.addEventListener('abort',onAbort,{once:true});if(signal.aborted)onAbort();});
      return await Promise.race([Promise.resolve().then(read),retired])===true&&!signal.aborted;
    }catch{return false;}
    finally{if(timer)clearTimeout(timer);if(onAbort)signal.removeEventListener('abort',onAbort);}
  }
  async run<T>(target:object,owner:AgentTaskOwner,operation:(lease:NativeExportLease)=>Promise<T>,isCurrent:()=>boolean|Promise<boolean>,signal?:AbortSignal,timeoutMs=30000):Promise<NativeExportResult<T>>{
    if(!target||typeof target!=='object'||signal?.aborted||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000||this.isPending(target))return {status:'unavailable'};
    const controller=new AbortController(),abort=()=>controller.abort();
    const finish=this.barrier.track(abort,owner);if(!finish)return {status:'unavailable'};
    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
    let gate=this.gates.get(target);if(!gate){gate=new BoundedCapture();this.gates.set(target,gate);}
    let active:NativeExportLease|undefined,polling=false;
    let beginNative!:()=>void;const nativeStarted=new Promise<void>(resolve=>{beginNative=resolve;});
    const publicResult=gate.run(async lease=>{
      active={...lease,beginNative:()=>{lease.assertCurrent();beginNative();},current:async()=>{
        try{lease.assertCurrent();const valid=await this.check(isCurrent,lease.signal);lease.assertCurrent();return valid;}catch{return false;}
      }};
      if(!await active.current())throw new Error('Native export source retired');
      return operation(active);
    },controller.signal,timeoutMs,nativeStarted);
    const watch=setInterval(()=>{
      if(polling||!active)return;polling=true;
      void active.current().then(valid=>{if(!valid)controller.abort();}).finally(()=>{polling=false;});
    },50);
    // This promise follows the native work, not the public timeout race.
    void gate.whenIdle().then(()=>{clearInterval(watch);signal?.removeEventListener('abort',abort);finish();});
    const value=await publicResult;
    if(value===undefined){clearInterval(watch);signal?.removeEventListener('abort',abort);}
    return value===undefined?{status:'retired',pending:gate.isPending}:{status:'completed',value};
  }
}

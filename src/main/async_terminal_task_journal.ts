import { isTerminalResultAcknowledgement, type TerminalResultAcknowledgement } from '../tools/terminal_task_results';
import path from 'node:path';
import { Worker, type WorkerOptions } from 'node:worker_threads';
import { isBrowserToolScope } from '../tools/browser_task_contracts';
import { isValidProfileId, type ProfileContext } from '../profiles/schemas';
import { TerminalTaskJournal, TerminalJournalDataError, TerminalJournalPathError, TerminalJournalVersionError,
  projectTerminalJournalPreparation, projectTerminalJournalResult } from './terminal_task_journal';
import type { TerminalWindowCloseReceipt } from '../core/rust_sidecar_client';
import type { TerminalReconciliationReceipt } from '../core/terminal_window_reconciliation';
import type { TerminalJournalReply, TerminalJournalRequest } from './terminal_task_journal_worker';

type Payload<T> = T extends unknown ? Omit<T, 'id'> : never;
type Pending = { operation: TerminalJournalRequest['operation']; resolve: (value: unknown) => void; reject: (error: Error) => void };
type Finalization = {
  context: ProfileContext; receipt: TerminalReconciliationReceipt; signature: string;
  running?: Promise<void>; cleanupRequested: boolean;
};
type Options = { workerFile?: string; createWorker?: (file: string, options: WorkerOptions) => Worker };
/** One serialized normal-profile writer. Private requests never start or reach the worker.
 * retireProfile is a tombstone and drain barrier; the host must await it before removing a profile directory.
 * The main host shares this service across chat, deletion, private cleanup and shutdown. */
export class AsyncTerminalTaskJournal {
  #private: TerminalTaskJournal;
  #worker?: Worker;
  #pending = new Map<number, Pending>();
  #finalizations = new Map<string, Finalization>();
  #retired = new Set<string>();
  #privateContexts = new Map<string, ProfileContext>();
  #sequence = 0;
  #closing = false;
  #quiescing = false;
  #privateClosing = new Set<string>();
  #privateWaiters = new Map<string, Set<() => void>>();
  #failed = false;
  #closePromise?: Promise<void>;
  constructor(private readonly rootDirectory: string, private readonly options: Options = {}) {
    this.#private = new TerminalTaskJournal(rootDirectory);
  }
  toJSON(): undefined { return undefined; }
  get pendingFinalizationCount(): number { return this.#finalizations.size; }
  #context(context: ProfileContext, deleting = false): ProfileContext {
    if (this.#closing || this.#quiescing || this.#failed || !context || !isValidProfileId(context.id) ||
      !(context.status === 'active' || deleting && ['pending-deletion','deleted'].includes(context.status)) ||
      !/^(persist|private):.+$/.test(context.partition) || !deleting && this.#retired.has(context.id)) throw new TerminalJournalDataError('Terminal journal is unavailable');
    return { id: context.id, name: '', partition: context.partition, isDefault: false, status: context.status };
  }
  #fail(): void {
    this.#failed = true;
    for (const pending of this.#pending.values()) pending.reject(new TerminalJournalDataError('Terminal journal worker is unavailable; outcome may be unknown'));
    this.#pending.clear();
  }
  #writer(): Worker {
    if (this.#worker) return this.#worker;
    const worker = (this.options.createWorker ?? ((file, options) => new Worker(file, options)))(
      this.options.workerFile ?? path.join(__dirname,'terminal_task_journal_worker.js'), { workerData: { rootDirectory: this.rootDirectory } });
    this.#worker = worker;
    worker.on('message', (reply: TerminalJournalReply) => {
      const pending = reply && this.#pending.get(reply.id);
      if (!pending || reply.operation !== pending.operation || typeof reply.ok !== 'boolean') { this.#fail(); return; }
      this.#pending.delete(reply.id);
      if (reply.ok) {
        if(pending.operation!=='list' && reply.value!==null){pending.reject(new TerminalJournalDataError('Invalid terminal journal acknowledgement'));this.#fail();return;}
        pending.resolve(reply.value);
      }
      else pending.reject(reply.code === 'version' ? new TerminalJournalVersionError('Unsupported terminal journal version') :
        reply.code === 'path' ? new TerminalJournalPathError('Terminal journal path is unavailable') : new TerminalJournalDataError('Terminal journal transaction failed'));
    });
    worker.on('error', () => this.#fail());
    worker.on('exit', () => { if (!this.#closing || this.#pending.size) this.#fail(); });
    return worker;
  }
  #send(request: Payload<TerminalJournalRequest>, duringDrain=false): Promise<unknown> {
    if(this.#closing || this.#quiescing && !duringDrain || this.#failed)return Promise.reject(new TerminalJournalDataError('Terminal journal is unavailable'));
    if (this.#pending.size >= 64) return Promise.reject(new TerminalJournalDataError('Terminal journal queue is full'));
    return new Promise((resolve,reject) => {
      try {
        const worker=this.#writer(),id=++this.#sequence;
        this.#pending.set(id,{operation:request.operation,resolve,reject});
        try { worker.postMessage({...request,id}); }
        catch { this.#pending.delete(id);reject(new TerminalJournalDataError('Terminal journal request could not be sent')); }
      } catch { reject(new TerminalJournalDataError('Terminal journal worker could not start')); }
    });
  }
  async prepare(context: ProfileContext, receipt: TerminalWindowCloseReceipt): Promise<void> {
    const current=this.#context(context),safe=projectTerminalJournalPreparation(current.id,receipt);
    if([...this.#finalizations.values()].some(entry=>entry.context.id===current.id&&entry.context.partition===current.partition))throw new TerminalJournalDataError('Terminal result is awaiting persistence confirmation');
    if(current.partition.startsWith('private:') && this.#privateClosing.has(JSON.stringify([current.id,current.partition])))throw new TerminalJournalDataError('Private terminal partition is closing');
    if(current.partition.startsWith('private:')) { this.#private.prepare(current,safe);this.#privateContexts.set(JSON.stringify([current.id,current.partition]),current);return; }
    await this.#send({operation:'prepare',context:current,receipt:safe});
    if(this.#retired.has(current.id))throw new TerminalJournalDataError('Terminal journal profile was retired during preparation');
  }
  #finalizationKey(context: ProfileContext, reference: Pick<TerminalReconciliationReceipt,'scope'|'actionId'|'commandSha256'>): string {
    const scope=reference.scope;
    return JSON.stringify([context.id,context.partition,scope.task_id,scope.profile_id,scope.window_id,scope.tab_id,
      scope.objective_revision,scope.generation,scope.observation_fingerprint,reference.actionId,reference.commandSha256]);
  }
  async finalize(context: ProfileContext, receipt: TerminalReconciliationReceipt): Promise<void> {
    const current=this.#context(context),safe=projectTerminalJournalResult(current.id,receipt),key=this.#finalizationKey(current,safe);
    const signature=JSON.stringify([key,safe.schemaVersion,safe.evidenceSha256,safe.closed,safe.operationalStatus,safe.effect,safe.impact,safe.goal,safe.taskStatus,safe.stepCount]);
    let entry=this.#finalizations.get(key);
    if(entry && entry.signature!==signature)throw new TerminalJournalDataError('Terminal result cannot replace an unconfirmed result');
    if(!entry){entry={context:current,receipt:safe,signature,cleanupRequested:false};this.#finalizations.set(key,entry);}
    await this.#persistFinalization(key,entry);
  }
  #persistFinalization(key:string,entry:Finalization,duringDrain=false):Promise<void>{
    if(entry.running)return entry.running;
    const operation=(async()=>{
      if(this.#retired.has(entry.context.id)||this.#finalizations.get(key)!==entry)throw new TerminalJournalDataError('Terminal result owner was retired');
      if(entry.context.partition.startsWith('private:'))this.#private.finalize(entry.context,entry.receipt);
      else await this.#send({operation:'finalize',context:entry.context,receipt:entry.receipt},duringDrain);
      if(this.#retired.has(entry.context.id))throw new TerminalJournalDataError('Terminal journal profile was retired during finalization');
      if(this.#finalizations.get(key)===entry){
        this.#finalizations.delete(key);
        if(entry.cleanupRequested)this.forgetPrivateRecord(entry.context,entry.receipt);
      }
    })();
    entry.running=operation.finally(()=>{entry.running=undefined;});
    return entry.running;
  }
  async #retryPending(duringDrain:boolean,current:()=>boolean):Promise<void>{
    for(const [key,entry] of [...this.#finalizations]){
      if(!current())throw new TerminalJournalDataError('Terminal finalization retry expired');
      if(this.#finalizations.get(key)===entry)await this.#persistFinalization(key,entry,duringDrain);
    }
  }
  /** Retries only the captured metadata. Never runs a browser action or model call. */
  async retryFinalizations(timeoutMs=5000):Promise<void>{
    this.#deadline(timeoutMs);
    if(this.#closing||this.#quiescing||this.#failed)throw new TerminalJournalDataError('Terminal journal is unavailable');
    let expired=false;let timer:ReturnType<typeof setTimeout>|undefined;
    try{await Promise.race([this.#retryPending(false,()=>!expired),new Promise<never>((_resolve,reject)=>{
      timer=setTimeout(()=>{expired=true;reject(new TerminalJournalDataError('Terminal finalization retry timed out'));},timeoutMs);
    })]);}finally{if(timer)clearTimeout(timer);}
  }
  async list(context: ProfileContext): Promise<ReturnType<TerminalTaskJournal['list']>> {
    const current=this.#context(context);
    if(current.partition.startsWith('private:')) return this.#private.list(current);
    return await this.#send({operation:'list',context:current}) as ReturnType<TerminalTaskJournal['list']>;
  }
  async acknowledge(context: ProfileContext, reference: TerminalResultAcknowledgement):Promise<void>{
    const current=this.#context(context);
    if(!isTerminalResultAcknowledgement(reference))throw new TerminalJournalDataError('Invalid terminal acknowledgement');
    const safe=structuredClone(reference);
    if(current.partition.startsWith('private:')){this.#private.acknowledge(current,safe);return;}
    await this.#send({operation:'acknowledge',context:current,reference:safe});
    if(this.#retired.has(current.id))throw new TerminalJournalDataError('Terminal acknowledgement owner was retired');
  }
  forgetPrivateRecord(context: ProfileContext, reference: Parameters<TerminalTaskJournal['forgetPrivateRecord']>[1]): void {
    if(!context?.partition?.startsWith('private:')||!isBrowserToolScope(reference.scope))throw new TerminalJournalDataError('Invalid private terminal cleanup');
    const pending=this.#finalizations.get(this.#finalizationKey(context,reference));
    if(pending){pending.cleanupRequested=true;return;}
    this.#private.forgetPrivateRecord(context,reference);
    if(this.#private.list({...context,status:'active'}).records.length===0)this.#privateIdle(context);
  }
  #privateIdle(context: ProfileContext): void {
    const key=JSON.stringify([context.id,context.partition]);this.#privateContexts.delete(key);
    for(const notify of this.#privateWaiters.get(key)??[])notify();
  }
  discardPrivate(context: ProfileContext): void {
    this.#private.discardPrivate(context);
    for(const [key,entry] of this.#finalizations)if(entry.context.id===context.id&&entry.context.partition===context.partition)this.#finalizations.delete(key);
    this.#privateIdle(context);
  }
  /** Only the trusted private-session coordinator calls this after closing its tabs. */
  async releasePrivatePartition(context: ProfileContext, timeoutMs=5000): Promise<void> {
    this.#deadline(timeoutMs);
    if(!context?.partition?.startsWith('private:'))throw new TerminalJournalDataError('Expected private terminal partition');
    const key=JSON.stringify([context.id,context.partition]);
    // Cleanup remains available after a normal writer failure or profile retirement.
    const records=this.#private.list({...context,status:'active'}).records;
    this.#privateClosing.add(key);
    if(records.length){
      let timer:ReturnType<typeof setTimeout>|undefined;let notify!:()=>void;
      const waiters=this.#privateWaiters.get(key)??new Set<()=>void>();this.#privateWaiters.set(key,waiters);
      try{await new Promise<void>((resolve,reject)=>{notify=resolve;waiters.add(notify);timer=setTimeout(()=>reject(new TerminalJournalDataError('Private terminal journal cleanup timed out')),timeoutMs);});}
      finally{if(timer)clearTimeout(timer);waiters.delete(notify);if(!waiters.size)this.#privateWaiters.delete(key);}
    }
    this.discardPrivate(context);
  }
  #deadline(timeoutMs:number): void {
    if(!Number.isFinite(timeoutMs)||timeoutMs<=0||timeoutMs>30000)throw new TerminalJournalDataError('Invalid terminal journal deadline');
  }
  /** Gate teardown on a settled writer. A timeout vetoes teardown without pretending to cancel disk I/O. */
  async runAfterDrain<T>(teardown:()=>Promise<T>,timeoutMs=5000):Promise<T>{
    this.#deadline(timeoutMs);
    if(this.#closing||this.#quiescing||this.#failed)throw new TerminalJournalDataError('Terminal journal is unavailable');
    this.#quiescing=true;let expired=false;let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const settled=(async()=>{await this.drain();await this.#retryPending(true,()=>!expired);})();
      await Promise.race([settled,new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>{expired=true;reject(new TerminalJournalDataError('Terminal journal drain timed out'));},timeoutMs);})]);
      if(this.#finalizations.size)throw new TerminalJournalDataError('Terminal results remain unconfirmed');
      if(timer)clearTimeout(timer);
      return await teardown();
    }finally{if(timer)clearTimeout(timer);this.#quiescing=false;}
  }
  async retireProfile(context: ProfileContext,timeoutMs=5000): Promise<void> {
    this.#deadline(timeoutMs);
    const current=this.#context(context,true);
    if(!current.partition.startsWith('persist:'))throw new TerminalJournalDataError('Profile retirement requires a normal profile context');
    // Install the tombstone before yielding, including while the queue is saturated.
    this.#retired.add(current.id);
    for(const [key,entry] of this.#finalizations)if(entry.context.id===current.id)this.#finalizations.delete(key);
    for(const privateContext of this.#privateContexts.values())if(privateContext.id===current.id){this.discardPrivate(privateContext);}
    let expired=false;let timer:ReturnType<typeof setTimeout>|undefined;
    const removal=(async()=>{
      await this.drain();
      if(expired)throw new TerminalJournalDataError('Terminal profile retirement timed out');
      await this.#send({operation:'deleteAll',context:current});
    })();
    try{await Promise.race([removal,new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>{expired=true;reject(new TerminalJournalDataError('Terminal profile retirement timed out'));},timeoutMs);})]);}
    finally{if(timer)clearTimeout(timer);}
  }
  async drain(): Promise<void> {
    // Capture pending requests without issuing a new operation or replaying writes.
    const waits=Array.from(this.#pending.values(),pending=>new Promise<void>(resolve=>{
      const oldResolve=pending.resolve,oldReject=pending.reject;
      pending.resolve=value=>{oldResolve(value);resolve();};pending.reject=error=>{oldReject(error);resolve();};
    }));
    await Promise.all(waits);
    if(this.#failed)throw new TerminalJournalDataError('Terminal journal drain failed');
  }
  close(): Promise<void> {
    if(this.#closePromise)return this.#closePromise;
    this.#closing=true;
    this.#closePromise=(async()=>{
      try{
        await this.drain();
        await Promise.allSettled([...this.#finalizations.values()].flatMap(entry=>entry.running?[entry.running]:[]));
        if(this.#finalizations.size)throw new TerminalJournalDataError('Terminal results remain unconfirmed');
        for(const context of this.#privateContexts.values())this.discardPrivate(context);
        this.#privateContexts.clear();
        if(this.#worker)await this.#worker.terminate();
      }catch(error){
        if(this.#failed&&this.#worker)await this.#worker.terminate();
        this.#closing=false;this.#closePromise=undefined;throw error;
      }
    })();
    return this.#closePromise;
  }
}

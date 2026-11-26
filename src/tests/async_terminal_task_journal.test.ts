import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { buildSync } from 'esbuild';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AsyncTerminalTaskJournal } from '../main/async_terminal_task_journal';
import { TerminalTaskJournal } from '../main/terminal_task_journal';
import { browserToolCommandDigest } from '../tools/browser_task_contracts';
import { terminalWindowCloseDigest } from '../tools/terminal_window_close';
import type { TerminalWindowCloseReceipt } from '../core/rust_sidecar_client';
import type { TerminalReconciliationReceipt } from '../core/terminal_window_reconciliation';
import type { ProfileContext } from '../profiles/schemas';
const context:ProfileContext={id:'profile-one',name:'SECRET_PROFILE_NAME',partition:'persist:profile-one',status:'active',isDefault:true};
const roots:string[]=[],services:AsyncTerminalTaskJournal[]=[];
let workerDirectory:string,workerFile:string;
function root(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-async-journal-'));roots.push(dir);return dir;}
function fixture(task='task-one'){
 const scope={task_id:task,profile_id:context.id,window_id:'window-one',tab_id:'tab-one',objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
 const command=browserToolCommandDigest({tool:'tab_close',tab_id:scope.tab_id});
 const prepared:TerminalWindowCloseReceipt={schema_version:1,scope,action_id:'action-one',command_sha256:command,evidence_sha256:terminalWindowCloseDigest({schema_version:1,before:scope,action_id:'action-one',command_sha256:command,state:{kind:'window_close_prepared',tab_ids:[scope.tab_id],active_tab_id:scope.tab_id}}),stage:'prepared',closed:false,state:{task_id:task,status:'Executing',step_count:1,active_url:'https://secret.test/RAW_SECRET',last_action:{value:'RAW_SECRET'},error_message:'RAW_SECRET'}};
 const result:TerminalReconciliationReceipt={schemaVersion:1,scope,actionId:'action-one',commandSha256:command,evidenceSha256:'b'.repeat(64),closed:true,operationalStatus:'succeeded',effect:'confirmed',impact:'nonblocking',goal:'complete',taskStatus:'Completed',stepCount:1};
 return{prepared,result};
}
function faultingService(dir:string){
 const control=new Int32Array(new SharedArrayBuffer(4)),operations:string[]=[];
 const journal=service(dir,{createWorker:(file,options)=>{
  const worker=new Worker(`const fs=require('node:fs');const {workerData}=require('node:worker_threads');const flag=new Int32Array(workerData.control);const original=fs.renameSync;fs.renameSync=function(from,to){if(String(to).endsWith('agent-terminal-journal.json')){if(Atomics.load(flag,0)===1)throw new Error('RAW_SECRET filesystem fault');if(Atomics.load(flag,0)===2)Atomics.wait(flag,0,2,80);}return original(from,to)};require(${JSON.stringify(workerFile)});`,{...options,workerData:{...options.workerData,control:control.buffer},eval:true});
  const send=worker.postMessage.bind(worker);worker.postMessage=message=>{operations.push(message.operation);send(message);};return worker;
 }});
 return{journal,control,operations};
}
function service(dir:string,options:ConstructorParameters<typeof AsyncTerminalTaskJournal>[1]={}){const value=new AsyncTerminalTaskJournal(dir,{workerFile,...options});services.push(value);return value;}
beforeAll(()=>{workerDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-journal-worker-'));workerFile=path.join(workerDirectory,'worker.cjs');buildSync({entryPoints:['src/main/terminal_task_journal_worker.ts'],bundle:true,platform:'node',format:'cjs',outfile:workerFile});});
afterEach(async()=>{for(const value of services.splice(0))await value.close().catch(()=>{});for(const dir of roots.splice(0))fs.rmSync(dir,{force:true,recursive:true});});
afterAll(()=>fs.rmSync(workerDirectory,{force:true,recursive:true}));
describe('off-main terminal receipt writer',()=>{
 it('commits FIFO preparation/finalization and drains before closing the worker, with metadata-only messages',async()=>{
  const dir=root(),messages:unknown[]=[],journal=service(dir,{createWorker:(file,options)=>{
   const worker=new Worker(file,options),send=worker.postMessage.bind(worker);
   worker.postMessage=(message)=>{messages.push(structuredClone(message));send(message);};return worker;
  }}),f=fixture();
  const first=journal.prepare(context,f.prepared),second=journal.finalize(context,f.result);
  f.prepared.scope.tab_id='mutated-after-send';
  const closing=journal.close();await Promise.all([first,second,closing]);
  expect(new TerminalTaskJournal(dir).list(context).records[0]).toMatchObject({stage:'reconciled'});
  expect(JSON.stringify(messages)).not.toMatch(/RAW_SECRET|SECRET_PROFILE_NAME|secret\.test/);
  await expect(journal.list(context)).rejects.toThrow('unavailable');expect(journal.close()).toBe(closing);
 });
 it('keeps private partitions in memory without starting a worker or creating a directory',async()=>{
  const dir=path.join(root(),'never-created'),journal=service(dir,{createWorker:()=>{throw new Error('Private worker started');}}),f=fixture(),privateContext={...context,partition:'private:session-one'};
  await journal.prepare(privateContext,f.prepared);await journal.finalize(privateContext,f.result);
  expect((await journal.list(privateContext)).records).toHaveLength(1);expect(fs.existsSync(dir)).toBe(false);
  journal.forgetPrivateRecord(privateContext,{scope:f.result.scope,actionId:f.result.actionId,commandSha256:f.result.commandSha256});
  expect((await journal.list(privateContext)).records).toHaveLength(0);expect(JSON.stringify(journal)).toBeUndefined();
 });
 it('drains prior writes and tombstones the profile before deleting its receipts, without recreating the directory',async()=>{
  const dir=root(),journal=service(dir),f=fixture();
  const writing=journal.prepare(context,f.prepared);const writeResult=writing.catch(error=>error);const deleting=journal.retireProfile({...context,status:'pending-deletion'});
  await expect(journal.prepare(context,f.prepared)).rejects.toThrow('unavailable');
  await deleting;expect(await writeResult).toBeInstanceOf(Error);
  fs.rmSync(path.join(dir,context.id),{recursive:true,force:true});
  await expect(journal.finalize(context,f.result)).rejects.toThrow('unavailable');
  await expect(journal.list(context)).rejects.toThrow('unavailable');expect(fs.existsSync(path.join(dir,context.id))).toBe(false);
  await journal.retireProfile({...context,status:'deleted'});
 });
 it('retires all private partitions of a profile and leaves another profile available',async()=>{
  const journal=service(root()),f=fixture(),a={...context,partition:'private:a'},b={...context,partition:'private:b'};
  await journal.prepare(a,f.prepared);await journal.prepare(b,f.prepared);await journal.retireProfile(context);
  await expect(journal.prepare(b,f.prepared)).rejects.toThrow('unavailable');
  const other={...context,id:'profile-two',partition:'persist:profile-two'};expect((await journal.list(other)).records).toEqual([]);
 });
 it('leaves the host event loop responsive while real worker fsync is deliberately blocked',async()=>{
  const dir=root(),journal=service(dir,{createWorker:(file,options)=>new Worker(`const fs=require('node:fs');const original=fs.fsyncSync;fs.fsyncSync=function(fd){Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,60);return original(fd);};require(${JSON.stringify(file)});`,{...options,eval:true})});
  let ticks=0;const timer=setInterval(()=>{ticks++;},5);
  try{await journal.prepare(context,fixture().prepared);}finally{clearInterval(timer);}
  expect(ticks).toBeGreaterThan(5);expect(new TerminalTaskJournal(dir).list(context).records[0].stage).toBe('prepared');
 });
 it('bounds the queue and does not replay requests after unexpected worker exit',async()=>{
  const dir=root(),journal=service(dir,{createWorker:(_file,options)=>new Worker('setTimeout(()=>process.exit(1),40)',{...options,eval:true})}),f=fixture();
  const writes=Array.from({length:64},()=>journal.prepare(context,f.prepared));
  const rejected=Promise.allSettled(writes);
  await expect(journal.prepare(context,f.prepared)).rejects.toThrow('queue is full');
  const results=await rejected;expect(results.every(row=>row.status==='rejected')).toBe(true);
  await expect(journal.prepare(context,f.prepared)).rejects.toThrow('unavailable');
  expect(fs.existsSync(path.join(dir,context.id))).toBe(false);await expect(journal.close()).rejects.toThrow('drain failed');
 });
 it('does not replay a transaction committed before worker death but lacking its acknowledgement',async()=>{
  const dir=root(),journal=service(dir,{createWorker:(file,options)=>new Worker(`const {parentPort}=require('node:worker_threads');parentPort.postMessage=()=>process.exit(1);require(${JSON.stringify(workerFile)});`,{...options,eval:true})}),f=fixture();
  await expect(journal.prepare(context,f.prepared)).rejects.toThrow('outcome may be unknown');
  expect(new TerminalTaskJournal(dir).list(context).records[0].stage).toBe('prepared');
  await expect(journal.prepare(context,f.prepared)).rejects.toThrow('unavailable');
  expect(new TerminalTaskJournal(dir).list(context).records).toHaveLength(1);
 });
 it('allows exact private cleanup after a normal writer failure without starting a replacement worker',async()=>{
  const dir=root();let starts=0;
  const journal=service(dir,{createWorker:(_file,options)=>{starts++;return new Worker('process.exit(1)',{...options,eval:true});}}),f=fixture(),privateContext={...context,partition:'private:cleanup'};
  await journal.prepare(privateContext,f.prepared);await expect(journal.prepare(context,f.prepared)).rejects.toThrow();
  expect(()=>journal.forgetPrivateRecord(privateContext,{scope:f.result.scope,actionId:f.result.actionId,commandSha256:f.result.commandSha256})).not.toThrow();
  expect(starts).toBe(1);expect(fs.readdirSync(dir)).toEqual([]);
 });
 it('does not enqueue a deferred retirement delete after close has started draining',async()=>{
  const journal=service(root()),f=fixture();
  const writing=journal.prepare(context,f.prepared).catch(error=>error);
  const retirement=journal.retireProfile({...context,status:'pending-deletion'}).catch(error=>error);
  await journal.close();
  expect(await writing).toBeInstanceOf(Error);expect(await retirement).toBeInstanceOf(Error);
 });
 it('waits for private task reconciliation before releasing a partition and refuses new preparations',async()=>{
  const journal=service(path.join(root(),'no-private-files')),{prepared,result}=fixture(),privateContext={...context,partition:'private:reconcile'};
  await journal.prepare(privateContext,prepared);let released=false;
  const cleanup=journal.releasePrivatePartition(privateContext).then(()=>{released=true;});
  await Promise.resolve();expect(released).toBe(false);
  await expect(journal.prepare(privateContext,fixture('second-task').prepared)).rejects.toThrow('closing');
  await journal.finalize(privateContext,result);expect(released).toBe(false);
  journal.forgetPrivateRecord(privateContext,{scope:result.scope,actionId:result.actionId,commandSha256:result.commandSha256});
  await cleanup;expect((await journal.list(privateContext)).records).toEqual([]);
  await expect(journal.prepare(privateContext,prepared)).rejects.toThrow('closing');
 });
 it('vetoes private cleanup on timeout, retaining metadata for finalization and an explicit retry',async()=>{
  const journal=service(root()),f=fixture(),privateContext={...context,partition:'private:timeout'};
  await journal.prepare(privateContext,f.prepared);
  await expect(journal.releasePrivatePartition(privateContext,10)).rejects.toThrow('timed out');
  expect((await journal.list(privateContext)).records[0].stage).toBe('prepared');
  await journal.finalize(privateContext,f.result);journal.forgetPrivateRecord(privateContext,{scope:f.result.scope,actionId:f.result.actionId,commandSha256:f.result.commandSha256});
  await journal.releasePrivatePartition(privateContext);
 });
 it('does not read a normal partition on the main thread through the private cleanup entry',async()=>{
  const journal=service(path.join(root(),'nonexistent'));
  await expect(journal.releasePrivatePartition(context)).rejects.toThrow('Expected private');
 });
 it('vetoes teardown after a bounded drain expires and permits a fresh drain after storage settles',async()=>{
  const journal=service(root(),{createWorker:(file,options)=>new Worker(`const fs=require('node:fs');const original=fs.fsyncSync;fs.fsyncSync=function(fd){Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,40);return original(fd)};require(${JSON.stringify(workerFile)});`,{...options,eval:true})});
  const writing=journal.prepare(context,fixture().prepared);let teardownCalls=0;
  const shutdown=journal.runAfterDrain(async()=>{teardownCalls++;},10);
  await expect(journal.prepare(context,fixture('rejected-task').prepared)).rejects.toThrow('unavailable');
  await expect(shutdown).rejects.toThrow('timed out');await writing;expect(teardownCalls).toBe(0);
  await journal.runAfterDrain(async()=>{teardownCalls++;});expect(teardownCalls).toBe(1);
 });
 it('retains a timed-out profile and does not schedule a late deletion after its pending write settles',async()=>{
  const dir=root(),journal=service(dir,{createWorker:(file,options)=>new Worker(`const fs=require('node:fs');const original=fs.fsyncSync;fs.fsyncSync=function(fd){Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,40);return original(fd)};require(${JSON.stringify(workerFile)});`,{...options,eval:true})}),f=fixture();
  const writing=journal.prepare(context,f.prepared).catch(error=>error);
  await expect(journal.retireProfile({...context,status:'pending-deletion'},10)).rejects.toThrow('timed out');
  expect(await writing).toBeInstanceOf(Error);
  expect(new TerminalTaskJournal(dir).list(context).records[0].stage).toBe('prepared');
  await journal.retireProfile({...context,status:'pending-deletion'});expect(new TerminalTaskJournal(dir).list(context).records).toEqual([]);
 });
 it('unfreezes the writer after a teardown callback fails instead of closing it prematurely',async()=>{
  const journal=service(root()),f=fixture();
  await expect(journal.runAfterDrain(async()=>{throw new Error('Controlled teardown failure');})).rejects.toThrow('Controlled');
  await journal.prepare(context,f.prepared);expect((await journal.list(context)).records).toHaveLength(1);
 });
 it('retains a failed final receipt, vetoes teardown and retries only immutable metadata after repair',async()=>{
  const dir=root(),{journal,control,operations}=faultingService(dir),f=fixture();await journal.prepare(context,f.prepared);
  Atomics.store(control,0,1);await expect(journal.finalize(context,f.result)).rejects.toThrow('transaction failed');
  expect(journal.pendingFinalizationCount).toBe(1);expect(new TerminalTaskJournal(dir).list(context).records[0].stage).toBe('prepared');
  await expect(journal.prepare(context,fixture('new-close').prepared)).rejects.toThrow('awaiting persistence');
  await expect(journal.finalize(context,{...f.result,goal:'pending',taskStatus:'Suspended'})).rejects.toThrow('replace an unconfirmed');
  let teardowns=0;await expect(journal.runAfterDrain(async()=>{teardowns++;})).rejects.toThrow('transaction failed');expect(teardowns).toBe(0);
  const before=operations.filter(value=>value==='prepare').length;Atomics.store(control,0,0);
  await journal.retryFinalizations();expect(journal.pendingFinalizationCount).toBe(0);expect(new TerminalTaskJournal(dir).list(context).records[0].stage).toBe('reconciled');
  expect(operations.filter(value=>value==='prepare')).toHaveLength(before);await journal.runAfterDrain(async()=>{teardowns++;});expect(teardowns).toBe(1);
 });
 it('retries an unconfirmed result inside the shutdown gate before starting resource teardown',async()=>{
  const dir=root(),{journal,control}=faultingService(dir),f=fixture();await journal.prepare(context,f.prepared);
  Atomics.store(control,0,1);await expect(journal.finalize(context,f.result)).rejects.toThrow();Atomics.store(control,0,0);
  await journal.runAfterDrain(async()=>{expect(journal.pendingFinalizationCount).toBe(0);expect(new TerminalTaskJournal(dir).list(context).records[0].stage).toBe('reconciled');await journal.close();});
 });
 it('does not close a healthy worker with an unconfirmed result and permits retry after close is vetoed',async()=>{
  const {journal,control}=faultingService(root()),f=fixture();await journal.prepare(context,f.prepared);
  Atomics.store(control,0,1);await expect(journal.finalize(context,f.result)).rejects.toThrow();await expect(journal.close()).rejects.toThrow('unconfirmed');
  expect((await journal.list(context)).records[0].stage).toBe('prepared');Atomics.store(control,0,0);await journal.retryFinalizations();await journal.close();
 });
 it('keeps failed private metadata until finalization succeeds, then completes the deferred owning cleanup without disk',async()=>{
  const directory=path.join(root(),'private-no-files'),journal=service(directory,{createWorker:()=>{throw new Error('Private worker started');}}),privateContext={...context,partition:'private:write-failure'},f=fixture();
  await journal.prepare(privateContext,f.prepared);const fault=vi.spyOn(TerminalTaskJournal.prototype,'finalize').mockImplementationOnce(()=>{throw new Error('Controlled private transaction failure');});
  try{await expect(journal.finalize(privateContext,f.result)).rejects.toThrow('Controlled');}finally{fault.mockRestore();}
  journal.forgetPrivateRecord(privateContext,{scope:f.result.scope,actionId:f.result.actionId,commandSha256:f.result.commandSha256});
  expect((await journal.list(privateContext)).records[0].stage).toBe('prepared');
  const cleanup=journal.releasePrivatePartition(privateContext);await journal.retryFinalizations();await cleanup;
  expect(journal.pendingFinalizationCount).toBe(0);expect((await journal.list(privateContext)).records).toEqual([]);expect(fs.existsSync(directory)).toBe(false);
 });
 it('drops only the explicitly deleted profile pending result and never retries it after directory removal',async()=>{
  const dir=root(),{journal,control,operations}=faultingService(dir),f=fixture();await journal.prepare(context,f.prepared);
  Atomics.store(control,0,1);await expect(journal.finalize(context,f.result)).rejects.toThrow();Atomics.store(control,0,0);
  await journal.retireProfile({...context,status:'pending-deletion'});expect(journal.pendingFinalizationCount).toBe(0);
  fs.rmSync(path.join(dir,context.id),{recursive:true,force:true});const count=operations.length;await journal.retryFinalizations();expect(operations).toHaveLength(count);expect(fs.existsSync(path.join(dir,context.id))).toBe(false);
 });
 it('does not start another metadata retry after the retry deadline has expired',async()=>{
  const dir=root(),{journal,control}=faultingService(dir),a=fixture('first-result'),b=fixture('second-result');
  await journal.prepare(context,a.prepared);await journal.prepare(context,b.prepared);Atomics.store(control,0,1);
  await expect(journal.finalize(context,a.result)).rejects.toThrow();await expect(journal.finalize(context,b.result)).rejects.toThrow();
  Atomics.store(control,0,2);await expect(journal.retryFinalizations(10)).rejects.toThrow('timed out');await journal.drain();
  const rows=new TerminalTaskJournal(dir).list(context).records;expect(rows.map(row=>row.stage)).toEqual(['reconciled','prepared']);expect(journal.pendingFinalizationCount).toBe(1);
  Atomics.store(control,0,0);await journal.retryFinalizations();expect(journal.pendingFinalizationCount).toBe(0);
 });
 it('routes normal acknowledgements through the worker and keeps private acknowledgements off disk',async()=>{
  const dir=root(),journal=service(dir),f=fixture();await journal.prepare(context,f.prepared);await journal.finalize(context,f.result);
  const reference={id:(await journal.list(context)).records[0].id,evidenceSha256:f.result.evidenceSha256};await journal.acknowledge(context,reference);
  expect(new TerminalTaskJournal(dir).list(context).records[0].acknowledgedAtMs).not.toBeNull();await expect(journal.acknowledge({...context,id:'profile-two',partition:'persist:profile-two'},reference)).rejects.toThrow();
  const privateContext={...context,partition:'private:acknowledge'},privateService=service(path.join(dir,'never-created'),{createWorker:()=>{throw new Error('Private worker');}});await privateService.prepare(privateContext,f.prepared);await privateService.finalize(privateContext,f.result);
  await privateService.acknowledge(privateContext,{id:(await privateService.list(privateContext)).records[0].id,evidenceSha256:f.result.evidenceSha256});expect((await privateService.list(privateContext)).records[0].acknowledgedAtMs).not.toBeNull();expect(fs.existsSync(path.join(dir,'never-created'))).toBe(false);
 });
 it('rejects invalid content-bearing metadata before creating any worker',async()=>{
  const journal=service(root(),{createWorker:()=>{throw new Error('Should not start');}}),f=fixture();
  await expect(journal.finalize(context,{...f.result,rawPage:'RAW_SECRET'} as any)).rejects.toThrow('metadata');
  await expect(journal.prepare(context,{...f.prepared,command_sha256:'RAW_SECRET'})).rejects.toThrow('preparation');
 });
 it('reports version failures without downgrading or echoing storage error details',async()=>{
  const dir=root(),backend=new TerminalTaskJournal(dir),f=fixture();backend.prepare(context,f.prepared);
  const file=path.join(dir,context.id,'agent-terminal-journal.json');fs.writeFileSync(file,JSON.stringify({schemaVersion:99,raw:'RAW_SECRET'}));
  const journal=service(dir);await expect(journal.list(context)).rejects.toThrow('Unsupported terminal journal version');
  expect(JSON.parse(fs.readFileSync(file,'utf8')).schemaVersion).toBe(99);
 });
});

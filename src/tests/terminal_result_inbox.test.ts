import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TerminalTaskJournal } from '../main/terminal_task_journal';
import { TerminalContinuationStore } from '../main/terminal_continuation_store';
import { terminalJournalResultId } from '../main/terminal_task_journal';
import { TerminalResultInbox } from '../main/terminal_result_inbox';
import { browserToolCommandDigest } from '../tools/browser_task_contracts';
import { terminalWindowCloseDigest } from '../tools/terminal_window_close';
import type { ProfileContext } from '../profiles/schemas';
import type { TerminalWindowCloseReceipt } from '../core/rust_sidecar_client';
import type { TerminalReconciliationReceipt } from '../core/terminal_window_reconciliation';
const {handlers}=vi.hoisted(()=>({handlers:new Map<string,(event:any,payload?:unknown)=>Promise<any>>()}));
vi.mock('electron',()=>({ipcMain:{handle:(name:string,handler:any)=>handlers.set(name,handler)}}));
import { registerTerminalResultIpc } from '../main/terminal_result_ipc';
import { windowContextRegistry } from '../profiles/window_context_registry';
const profile:ProfileContext={id:'profile-one',partition:'persist:profile-one',status:'active',name:'PRIVATE_PROFILE_NAME',isDefault:true};
function fixture(context=profile,task='task-one'){
 const scope={task_id:task,profile_id:context.id,window_id:'window-one',tab_id:'tab-one',objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)},command=browserToolCommandDigest({tool:'tab_close',tab_id:'tab-one'});
 const prepared:TerminalWindowCloseReceipt={schema_version:1,scope,action_id:'action-one',command_sha256:command,evidence_sha256:terminalWindowCloseDigest({schema_version:1,before:scope,action_id:'action-one',command_sha256:command,state:{kind:'window_close_prepared',tab_ids:['tab-one'],active_tab_id:'tab-one'}}),stage:'prepared',closed:false,state:{task_id:task,status:'Executing',step_count:1,active_url:'https://private.invalid/RAW_SECRET',last_action:null,error_message:null}};
 const result:TerminalReconciliationReceipt={schemaVersion:1,scope,actionId:'action-one',commandSha256:command,evidenceSha256:'b'.repeat(64),closed:true,operationalStatus:'succeeded',effect:'confirmed',impact:'nonblocking',goal:'complete',taskStatus:'Completed',stepCount:1};
 return{prepared,result};
}
let root:string,backend:TerminalTaskJournal,inbox:TerminalResultInbox,active:boolean;
const notify=vi.fn();
function caller(context=profile,id=1){
 const sender=Object.assign(new EventEmitter(),{id,isDestroyed:()=>false,mainFrame:{isDestroyed:()=>false,parent:null}});
 const window=Object.assign(new EventEmitter(),{id,webContents:sender,isDestroyed:()=>false});
 windowContextRegistry.bindWindow(window as any,context);windowContextRegistry.activateWindow(window as any,context);
 return{event:{sender,senderFrame:sender.mainFrame},window};
}
beforeEach(()=>{
 root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-result-inbox-'));backend=new TerminalTaskJournal(root);active=true;notify.mockClear();handlers.clear();windowContextRegistry.clear();
 inbox=new TerminalResultInbox({list:async context=>backend.list(context),acknowledge:async(context,reference)=>backend.acknowledge(context,reference)},()=>active,notify);
});
afterEach(()=>{inbox.close();windowContextRegistry.clear();fs.rmSync(root,{recursive:true,force:true});});
describe('terminal result inbox',()=>{
 it('projects durable unread results without scope/content and records explicit reading independently of goal state',async()=>{
  const f=fixture();backend.prepare(profile,f.prepared);expect((await inbox.list(profile)).items).toEqual([]);
  backend.finalize(profile,{...f.result,goal:'pending',taskStatus:'Suspended'});const response=await inbox.list(profile),item=response.items[0];
  expect(Object.keys(item).sort()).toEqual(['closed','effect','evidenceSha256','goal','id','updatedAtMs']);expect(JSON.stringify(response)).not.toMatch(/RAW_SECRET|PRIVATE_PROFILE_NAME|private\.invalid|task-one|window-one/);
  await inbox.acknowledge(profile,{id:item.id,evidenceSha256:item.evidenceSha256});expect((await inbox.list(profile)).items).toEqual([]);expect(backend.list(profile).records[0].result?.goal).toBe('pending');
 });
 it('requires a committed exact receipt before notifying and refuses publication after cancellation',async()=>{
  const f=fixture(),controller=new AbortController();backend.prepare(profile,f.prepared);
  await expect(inbox.publish(profile,f.result,controller.signal)).rejects.toThrow('committed');expect(notify).not.toHaveBeenCalled();
  backend.finalize(profile,f.result);await expect(inbox.publish(profile,{...f.result,goal:'uncertain',taskStatus:'Suspended'},controller.signal)).rejects.toThrow('committed');
  controller.abort();await expect(inbox.publish(profile,f.result,controller.signal)).rejects.toThrow('expired');expect(notify).not.toHaveBeenCalled();
 });
 it('retains private projections in memory after task cleanup and discards them with their session',async()=>{
  const context={...profile,partition:'private:inbox'},f=fixture(context);backend.prepare(context,f.prepared);backend.finalize(context,f.result);
  await inbox.publish(context,f.result,new AbortController().signal);await inbox.publish(context,f.result,new AbortController().signal);expect((await inbox.list(context)).items).toHaveLength(1);
  backend.forgetPrivateRecord(context,{scope:f.result.scope,actionId:f.result.actionId,commandSha256:f.result.commandSha256});expect(backend.list(context).records).toEqual([]);
  const item=(await inbox.list(context)).items[0];expect((await inbox.list({...context,partition:'private:other'})).items).toEqual([]);expect((await inbox.list(profile)).items).toEqual([]);
  await inbox.acknowledge(context,{id:item.id,evidenceSha256:item.evidenceSha256});await inbox.acknowledge(context,{id:item.id,evidenceSha256:item.evidenceSha256});expect((await inbox.list(context)).items).toEqual([]);expect(fs.readdirSync(root)).toEqual([]);
  inbox.discardPrivate(context);await expect(inbox.acknowledge(context,{id:item.id,evidenceSha256:item.evidenceSha256})).rejects.toThrow('unavailable');
 });
 it('refuses another private result at capacity without evicting unread items',async()=>{
  const context={...profile,partition:'private:capacity'};
  for(let i=0;i<128;i++){const f=fixture(context,`task-${i}`);backend.prepare(context,f.prepared);backend.finalize(context,f.result);await inbox.publish(context,f.result,new AbortController().signal);backend.forgetPrivateRecord(context,{scope:f.result.scope,actionId:f.result.actionId,commandSha256:f.result.commandSha256});}
  expect(()=>inbox.assertCapacity(context)).toThrow('capacity');const overflow=fixture(context,'overflow');backend.prepare(context,overflow.prepared);backend.finalize(context,overflow.result);
  await expect(inbox.publish(context,overflow.result,new AbortController().signal)).rejects.toThrow('capacity');expect((await inbox.list(context)).items).toHaveLength(128);
 });
 it('invalidates an asynchronous read or publication if the profile is retired while storage is pending',async()=>{
  const f=fixture();backend.prepare(profile,f.prepared);backend.finalize(profile,f.result);let release!:()=>void;
  const journal={list:async()=>{await new Promise<void>(resolve=>{release=resolve;});return backend.list(profile);},acknowledge:async()=>{}};
  inbox=new TerminalResultInbox(journal,()=>active,notify);const response=inbox.list(profile);active=false;release();await expect(response).rejects.toThrow('context');expect(notify).not.toHaveBeenCalled();
 });
});
describe('sender-scoped terminal result IPC',()=>{
 it('rejects page/subframe/closing callers and renderer-provided destination selectors',async()=>{
  registerTerminalResultIpc(inbox);const list=handlers.get('agent-terminal-results-list')!,ack=handlers.get('agent-terminal-result-acknowledge')!,owner=caller();
  expect((await list(owner.event,{profileId:'profile-two'})).success).toBe(false);
  expect((await list({...owner.event,senderFrame:{...owner.event.senderFrame,parent:{}}})).success).toBe(false);
  expect((await list({...owner.event,sender:{...owner.event.sender,id:999}})).success).toBe(false);
  expect((await ack(owner.event,{id:'a'.repeat(64),evidenceSha256:'b'.repeat(64),partition:'persist:other'})).success).toBe(false);
  windowContextRegistry.beginWindowClose(owner.window as any);expect((await list(owner.event)).success).toBe(false);
 });
 it('returns only the caller partition and does not acknowledge a result from another profile',async()=>{
  const f=fixture();backend.prepare(profile,f.prepared);backend.finalize(profile,f.result);registerTerminalResultIpc(inbox);const owner=caller(),other=caller({...profile,id:'profile-two',partition:'persist:profile-two'},2);
  const response=await handlers.get('agent-terminal-results-list')!(owner.event),item=response.items[0];expect(response.profileId).toBe(profile.id);
  expect((await handlers.get('agent-terminal-results-list')!(other.event)).items).toEqual([]);
  expect((await handlers.get('agent-terminal-result-acknowledge')!(other.event,{id:item.id,evidenceSha256:item.evidenceSha256})).success).toBe(false);
  expect((await handlers.get('agent-terminal-result-acknowledge')!(owner.event,{id:item.id,evidenceSha256:item.evidenceSha256})).success).toBe(true);expect((await inbox.list(profile)).items).toEqual([]);
 });
 it('discards results when the owning window is rebound before a read completes',async()=>{
  let release!:()=>void;inbox=new TerminalResultInbox({list:async context=>{await new Promise<void>(resolve=>{release=resolve;});return backend.list(context);},acknowledge:async()=>{}},()=>active,notify);registerTerminalResultIpc(inbox);
  const owner=caller(),pending=handlers.get('agent-terminal-results-list')!(owner.event);windowContextRegistry.bindWindow(owner.window as any,{...profile,id:'profile-two',partition:'persist:profile-two'});release();const response=await pending;expect(response.success).toBe(false);expect(response.items).toBeUndefined();
 });
 it('returns a fixed error instead of reflecting storage details',async()=>{
  inbox=new TerminalResultInbox({list:async()=>{throw new Error('RAW_SECRET_PATH');},acknowledge:async()=>{}},()=>true,notify);registerTerminalResultIpc(inbox);const response=await handlers.get('agent-terminal-results-list')!(caller().event);expect(response.success).toBe(false);expect(JSON.stringify(response)).not.toContain('RAW_SECRET_PATH');
 });
});


describe('sender-scoped terminal continuation IPC',()=>{
 function setupContinuation(){
  const f=fixture();f.result.goal='pending';f.result.taskStatus='Suspended';backend.prepare(profile,f.prepared);backend.finalize(profile,f.result);
  const store=new TerminalContinuationStore(()=>active);store.capture(profile,f.result,{schemaVersion:1,taskId:f.result.scope.task_id,objectiveRevision:1,objective:'Continue the original task',strategy:'Observe the current permitted page'},new AbortController().signal);
  const reference={id:terminalJournalResultId(f.result),evidenceSha256:f.result.evidenceSha256};return{store,reference};
 }
 it('projects only availability and routes an explicit reference to its trusted shell owner',async()=>{
  const {store,reference}=setupContinuation(),resume=vi.fn(async()=>({success:true}));registerTerminalResultIpc(inbox,{continuations:store,continueTask:resume});const owner=caller();
  const listed=await handlers.get('agent-terminal-results-list')!(owner.event);expect(listed.continuations).toHaveLength(1);expect(listed.continuations[0].id).toBe(reference.id);expect(JSON.stringify(listed)).not.toContain('Continue the original task');
  const result=await handlers.get('agent-terminal-result-continue')!(owner.event,reference);expect(result.success).toBe(true);
  expect(resume).toHaveBeenCalledWith(expect.objectContaining({id:profile.id,partition:profile.partition}),reference,owner.window,expect.any(Function));
  await inbox.acknowledge(profile,reference);const after=await handlers.get('agent-terminal-results-list')!(owner.event);expect(after.items).toHaveLength(0);expect(after.continuations).toHaveLength(1);
 });
 it('refuses foreign profile, selectors, page, subframe and closing-window requests before invoking the host',async()=>{
  const {store,reference}=setupContinuation(),resume=vi.fn(async()=>({success:true}));registerTerminalResultIpc(inbox,{continuations:store,continueTask:resume});const owner=caller(),other=caller({...profile,id:'profile-two',partition:'persist:other'},2);
  const invoke=handlers.get('agent-terminal-result-continue')!;
  for(const [event,payload] of [[other.event,reference],[owner.event,{...reference,tabId:'injected'}],[owner.event,{...reference,profileId:profile.id}],[{...owner.event,senderFrame:{...owner.event.senderFrame,parent:{}}},reference],[{...owner.event,sender:{...owner.event.sender,id:999}},reference]])expect((await invoke(event,payload)).success).toBe(false);
  windowContextRegistry.beginWindowClose(owner.window as any);expect((await invoke(owner.event,reference)).success).toBe(false);expect(resume).not.toHaveBeenCalled();
 });
 it('revalidates ownership after the host await and reflects only a fixed failure',async()=>{
  const {store,reference}=setupContinuation();let release!:()=>void;const resume=vi.fn(async(_context:any,_ref:any,_owner:any,current:()=>boolean)=>{await new Promise<void>(resolve=>{release=resolve;});expect(current()).toBe(false);throw new Error('RAW_PRIVATE_CONTEXT');});
  registerTerminalResultIpc(inbox,{continuations:store,continueTask:resume});const owner=caller(),pending=handlers.get('agent-terminal-result-continue')!(owner.event,reference);
  windowContextRegistry.bindWindow(owner.window as any,{...profile,id:'other',partition:'persist:other'});release();const result=await pending;expect(result.success).toBe(false);expect(JSON.stringify(result)).not.toContain('RAW_PRIVATE_CONTEXT');
 });
});

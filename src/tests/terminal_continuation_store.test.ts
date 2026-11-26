import { describe, expect, it } from 'vitest';
import { TerminalContinuationStore } from '../main/terminal_continuation_store';
import { terminalJournalResultId } from '../main/terminal_task_journal';
import { browserToolCommandDigest } from '../tools/browser_task_contracts';
import type { TerminalReconciliationReceipt } from '../core/terminal_window_reconciliation';
import type { ProfileContext } from '../profiles/schemas';
const profile:ProfileContext={id:'profile-one',partition:'persist:profile-one',name:'',status:'active',isDefault:true};
function fixture(id='task') {
 const scope={task_id:id,profile_id:profile.id,window_id:'old-window',tab_id:'old-tab',objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
 const receipt:TerminalReconciliationReceipt={schemaVersion:1,scope,actionId:'action',commandSha256:browserToolCommandDigest({tool:'tab_close',tab_id:scope.tab_id}),evidenceSha256:'b'.repeat(64),closed:true,operationalStatus:'succeeded',effect:'confirmed',impact:'nonblocking',goal:'pending',taskStatus:'Suspended',stepCount:1};
 const checkpoint={schemaVersion:1 as const,taskId:id,objectiveRevision:1,objective:'Close and inspect the requested result',strategy:'Observe a fresh permitted source'};
 const reference={id:terminalJournalResultId(receipt),evidenceSha256:receipt.evidenceSha256};
 return{receipt,checkpoint,reference};
}
const signal=()=>new AbortController().signal;
describe('volatile terminal continuation ownership',()=>{
 it('indexes closed sanitized context without serializing content or retaining caller pointers',()=>{
  const store=new TerminalContinuationStore(()=>true),f=fixture();store.capture(profile,f.receipt,f.checkpoint,signal());
  f.checkpoint.objective='mutated';f.receipt.scope.tab_id='mutated';
  expect(JSON.stringify(store)).toBeUndefined();const lease=store.claim(profile,f.reference);
  expect(lease.context.objective).toContain('Close and inspect');expect(lease.receipt.scope.tab_id).toBe('old-tab');
  lease.context.objective='caller mutation';lease.release();expect(store.claim(profile,f.reference).context.objective).toContain('Close and inspect');
 });
 it('grants one claim, restores pre-adoption failures and consumes an adopted attempt once',()=>{
  const store=new TerminalContinuationStore(()=>true),f=fixture();store.capture(profile,f.receipt,f.checkpoint,signal());
  const first=store.claim(profile,f.reference);expect(store.available(profile,f.reference)).toBe(false);expect(()=>store.claim(profile,f.reference)).toThrow();
  first.release();first.release();expect(store.available(profile,f.reference)).toBe(true);expect(first.current()).toBe(false);
  const adopted=store.claim(profile,f.reference);adopted.adopt();expect(adopted.current()).toBe(true);adopted.release();
  expect(store.available(profile,f.reference)).toBe(false);expect(()=>store.claim(profile,f.reference)).toThrow();
 });
 it.each(['profile','private-session','digest','extra'])('rejects a foreign %s claim',kind=>{
  const store=new TerminalContinuationStore(()=>true),f=fixture();store.capture(profile,f.receipt,f.checkpoint,signal());
  const owner=kind==='profile'?{...profile,id:'other'}:kind==='private-session'?{...profile,partition:'private:other'}:profile;
  const ref=kind==='digest'?{...f.reference,evidenceSha256:'c'.repeat(64)}:kind==='extra'?{...f.reference,tab_id:'injected'}:f.reference;
  expect(store.available(owner,ref)).toBe(false);expect(()=>store.claim(owner,ref)).toThrow();expect(store.available(profile,f.reference)).toBe(true);
 });
 it('discards private context without touching normal data or another private session',()=>{
  const store=new TerminalContinuationStore(()=>true),f=fixture(),a={...profile,partition:'private:a'},b={...profile,partition:'private:b'};
  for(const context of [profile,a,b])store.capture(context,f.receipt,f.checkpoint,signal());const lease=store.claim(a,f.reference);
  store.discardPrivate(a);expect(lease.current()).toBe(false);lease.release();expect(store.available(a,f.reference)).toBe(false);expect(store.available(b,f.reference)).toBe(true);expect(store.available(profile,f.reference)).toBe(true);
 });
 it.each(['profile','restart','close'])('retires claims and prevents late release from recreating entries after %s',kind=>{
  const store=new TerminalContinuationStore(()=>true),f=fixture();store.capture(profile,f.receipt,f.checkpoint,signal());const lease=store.claim(profile,f.reference);
  if(kind==='profile')store.discardProfile(profile.id);else if(kind==='restart')store.clear();else store.close();
  expect(lease.current()).toBe(false);expect(()=>lease.adopt()).toThrow();lease.release();expect(store.available(profile,f.reference)).toBe(false);
 });
 it('checks profile status and capture expiry before retaining a context',()=>{
  let active=true;const store=new TerminalContinuationStore(()=>active),f=fixture(),controller=new AbortController();controller.abort();
  expect(()=>store.capture(profile,f.receipt,f.checkpoint,controller.signal)).toThrow();expect(store.available(profile,f.reference)).toBe(false);
  store.capture(profile,f.receipt,f.checkpoint,signal());const lease=store.claim(profile,f.reference);active=false;expect(lease.current()).toBe(false);expect(store.available(profile,f.reference)).toBe(false);
 });
 it('never stores complete, oversized, private-reference or mismatched checkpoint contexts',()=>{
  const store=new TerminalContinuationStore(()=>true),f=fixture();
  expect(store.capture(profile,{...f.receipt,goal:'complete',taskStatus:'Completed'},f.checkpoint,signal())).toBe(false);
  for(const context of [{...f.checkpoint,taskId:'other'},{...f.checkpoint,objective:'x'.repeat(16385)},{...f.checkpoint,strategy:'[private-input:v1:'+'a'.repeat(32)+']'},{...f.checkpoint,authorized:true}]) expect(store.capture(profile,f.receipt,context,signal())).toBe(false);
  expect(store.available(profile,f.reference)).toBe(false);
 });
 it('bounds per-session and total retained contexts without evicting an unresolved task',()=>{
  const store=new TerminalContinuationStore(()=>true);
  for(let i=0;i<128;i++){const f=fixture(`task-${i}`);store.capture(profile,f.receipt,f.checkpoint,signal());}
  expect(()=>store.assertCapacity(profile)).toThrow('capacity');expect(store.available(profile,fixture('task-0').reference)).toBe(true);
  const other={...profile,partition:'private:second'};for(let i=0;i<128;i++){const f=fixture(`second-${i}`);store.capture(other,f.receipt,f.checkpoint,signal());}
  expect(()=>store.assertCapacity({...profile,partition:'private:third'})).toThrow('capacity');
 });
});

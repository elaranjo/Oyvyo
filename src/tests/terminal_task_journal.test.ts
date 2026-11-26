import fs from 'fs';
import {createHash} from 'node:crypto';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { TerminalTaskJournal, TerminalJournalVersionError } from '../main/terminal_task_journal';
import { browserToolCommandDigest } from '../tools/browser_task_contracts';
import { terminalWindowCloseDigest } from '../tools/terminal_window_close';
import type { TerminalWindowCloseReceipt } from '../core/rust_sidecar_client';
import type { TerminalReconciliationReceipt } from '../core/terminal_window_reconciliation';
import type { ProfileContext } from '../profiles/schemas';
const roots:string[]=[];
const profile:ProfileContext={id:'profile-one',name:'Personal profile',partition:'persist:profile-one',status:'active',isDefault:true};
function fixture(task='task-1'){
 const scope={task_id:task,profile_id:profile.id,window_id:'window-1',tab_id:'tab-1',objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
 const command=browserToolCommandDigest({tool:'tab_close',tab_id:scope.tab_id});
 const prepared:TerminalWindowCloseReceipt={schema_version:1,scope,action_id:'action-1',command_sha256:command,evidence_sha256:terminalWindowCloseDigest({schema_version:1,before:scope,action_id:'action-1',command_sha256:command,state:{kind:'window_close_prepared',tab_ids:[scope.tab_id],active_tab_id:scope.tab_id}}),stage:'prepared',closed:false,state:{task_id:task,status:'Executing',step_count:1,active_url:'https://secret.test/?token=RAW_SECRET',last_action:null,error_message:null}};
 const result:TerminalReconciliationReceipt={schemaVersion:1,scope,actionId:'action-1',commandSha256:command,evidenceSha256:'b'.repeat(64),closed:true,operationalStatus:'succeeded',effect:'confirmed',impact:'nonblocking',goal:'complete',taskStatus:'Completed',stepCount:1};
 return{prepared,result};
}
function root(){const value=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-terminal-journal-test-'));roots.push(value);return value;}
afterEach(()=>{for(const value of roots.splice(0))fs.rmSync(value,{recursive:true,force:true});});
describe('accepted terminal metadata journal',()=>{
 it('commits preparation before final result and reloads strict metadata without page/query/secret fields',()=>{
  const directory=root(),journal=new TerminalTaskJournal(directory),f=fixture();
  journal.prepare(profile,f.prepared);
  expect(new TerminalTaskJournal(directory).list(profile).records[0]).toMatchObject({stage:'prepared',result:null});
  journal.finalize(profile,f.result);
  const loaded=new TerminalTaskJournal(directory).list(profile);expect(loaded.records[0]).toMatchObject({stage:'reconciled',result:f.result});
  const file=path.join(directory,profile.id,'agent-terminal-journal.json');
  expect(fs.readFileSync(file,'utf8')).not.toMatch(/RAW_SECRET|secret\.test|Personal profile|active_url|last_action/);
  loaded.records[0].prepared.scope.tab_id='changed';expect(journal.list(profile).records[0].prepared.scope.tab_id).toBe('tab-1');
  if(process.platform!=='win32')expect(fs.statSync(file).mode&0o777).toBe(0o600);
 });
 it('accepts exact retries and rejects a rewritten result or preparation after reconciliation',()=>{
  const directory=root(),journal=new TerminalTaskJournal(directory),f=fixture();journal.prepare(profile,f.prepared);journal.prepare(profile,structuredClone(f.prepared));
  journal.finalize(profile,f.result);const file=path.join(directory,profile.id,'agent-terminal-journal.json'),prior=fs.readFileSync(file,'utf8');
  journal.finalize(profile,structuredClone(f.result));expect(fs.readFileSync(file,'utf8')).toBe(prior);
  expect(()=>journal.prepare(profile,f.prepared)).toThrow('replace');
  expect(()=>journal.finalize(profile,{...f.result,goal:'uncertain',taskStatus:'Suspended'})).toThrow('rewritten');
 });
 it('keeps private partitions only in memory, isolated even when profile IDs are shared',()=>{
  const io=new Proxy({} as typeof fs,{get:()=>{throw new Error('Private journal attempted filesystem access');}});
  const journal=new TerminalTaskJournal(path.join(os.tmpdir(),'does-not-exist-private-journal'),{io}),f=fixture();
  const context={...profile,partition:'private:session-one'};journal.prepare(context,f.prepared);journal.finalize(context,f.result);
  expect(journal.list(context).records).toHaveLength(1);expect(journal.list({...context,partition:'private:session-two'}).records).toHaveLength(0);
  expect(JSON.stringify(journal)).toBeUndefined();journal.discardPrivate(context);expect(journal.list(context).records).toHaveLength(0);
 });
 it('retires only the owning private transaction, including during profile deletion',()=>{
  const journal=new TerminalTaskJournal(root()),context={...profile,partition:'private:session-owned'},first=fixture('first-task'),next=fixture('next-task');
  journal.prepare(context,first.prepared);journal.prepare(context,next.prepared);
  const reference={scope:first.prepared.scope,actionId:first.prepared.action_id,commandSha256:first.prepared.command_sha256};
  journal.forgetPrivateRecord({...context,status:'pending-deletion'},reference);
  expect(journal.list(context).records.map(row=>row.prepared.scope.task_id)).toEqual(['next-task']);
  journal.forgetPrivateRecord(context,reference);expect(journal.list(context).records).toHaveLength(1);
  journal.discardPrivate({...context,status:'deleted'});expect(journal.list(context).records).toHaveLength(0);
 });
 it.each(['profile','command','preparation','counter'])('rejects incompatible %s metadata before opening a store',mutation=>{
  const directory=root(),journal=new TerminalTaskJournal(directory),f=fixture();
  if(mutation==='profile')f.prepared.scope.profile_id='profile-two';
  if(mutation==='command')f.prepared.command_sha256='f'.repeat(64);
  if(mutation==='preparation')f.prepared.evidence_sha256='f'.repeat(64);
  if(mutation==='counter')f.prepared.state.step_count=-1;
  expect(()=>journal.prepare(profile,f.prepared)).toThrow('preparation');expect(fs.readdirSync(directory)).toEqual([]);
 });
 it('requires a matching preparation and closed schemas before finalizing',()=>{
  const journal=new TerminalTaskJournal(root()),f=fixture();expect(()=>journal.finalize(profile,f.result)).toThrow('matching');journal.prepare(profile,f.prepared);
  expect(()=>journal.finalize(profile,{...f.result,stepCount:2})).toThrow('matching');
  expect(()=>journal.finalize(profile,{...f.result,rawPage:'SECRET'} as any)).toThrow('matching');
  expect(()=>journal.finalize(profile,{...f.result,closed:false,operationalStatus:'unknown'})).toThrow('matching');
 });
 it('recovers corrupt primary from its validated backup without overwriting that backup with corruption',()=>{
  const directory=root(),journal=new TerminalTaskJournal(directory),f=fixture();journal.prepare(profile,f.prepared);journal.finalize(profile,f.result);
  const file=path.join(directory,profile.id,'agent-terminal-journal.json');fs.writeFileSync(file,'{interrupted');
  const recovered=new TerminalTaskJournal(directory);expect(recovered.list(profile)).toMatchObject({recoveredFromBackup:true,records:[{stage:'prepared'}]});
  recovered.finalize(profile,f.result);expect(recovered.list(profile).records[0].stage).toBe('reconciled');
  fs.writeFileSync(file,'{interrupted-again');expect(new TerminalTaskJournal(directory).list(profile).records[0].stage).toBe('prepared');
 });
 it('never downgrades an unsupported future version to an older backup',()=>{
  const directory=root(),journal=new TerminalTaskJournal(directory),f=fixture();journal.prepare(profile,f.prepared);journal.finalize(profile,f.result);
  const file=path.join(directory,profile.id,'agent-terminal-journal.json'),future={...JSON.parse(fs.readFileSync(file,'utf8')),schemaVersion:99};fs.writeFileSync(file,JSON.stringify(future));
  expect(()=>new TerminalTaskJournal(directory).list(profile)).toThrow(TerminalJournalVersionError);expect(JSON.parse(fs.readFileSync(file,'utf8')).schemaVersion).toBe(99);
 });
 it('refuses a symlinked journal even with a valid backup',()=>{
  const directory=root(),journal=new TerminalTaskJournal(directory),f=fixture();journal.prepare(profile,f.prepared);journal.finalize(profile,f.result);
  const file=path.join(directory,profile.id,'agent-terminal-journal.json'),outside=path.join(directory,'outside');fs.writeFileSync(outside,'untouched');fs.unlinkSync(file);fs.symlinkSync(outside,file);
  expect(()=>journal.list(profile)).toThrow('unsafe');expect(fs.readFileSync(outside,'utf8')).toBe('untouched');
 });
 it('keeps the previous durable preparation when replacing the final result fails, then allows exact retry',()=>{
  const directory=root(),f=fixture();new TerminalTaskJournal(directory).prepare(profile,f.prepared);
  const io={...fs,renameSync:(from:fs.PathLike,to:fs.PathLike)=>{if(String(to).endsWith('agent-terminal-journal.json'))throw new Error('Controlled replacement failure');fs.renameSync(from,to);}} as typeof fs;
  expect(()=>new TerminalTaskJournal(directory,{io}).finalize(profile,f.result)).toThrow('replacement');
  expect(new TerminalTaskJournal(directory).list(profile).records[0].stage).toBe('prepared');
  expect(fs.readdirSync(path.join(directory,profile.id)).some(name=>name.endsWith('.tmp'))).toBe(false);
  const retry=new TerminalTaskJournal(directory);retry.finalize(profile,f.result);expect(retry.list(profile).records[0].stage).toBe('reconciled');
 });
 it('does not acknowledge initial preparation if file fsync fails',()=>{
  const directory=root(),f=fixture(),io={...fs,fsyncSync:(fd:number)=>{if(fs.fstatSync(fd).isFile())throw new Error('Controlled fsync failure');fs.fsyncSync(fd);}} as typeof fs;
  expect(()=>new TerminalTaskJournal(directory,{io}).prepare(profile,f.prepared)).toThrow('fsync');
  expect(new TerminalTaskJournal(directory).list(profile).records).toEqual([]);
  expect(fs.readdirSync(path.join(directory,profile.id)).some(name=>name.endsWith('.tmp'))).toBe(false);
 });
 it('reconfirms durability on an exact retry after a directory-sync failure instead of trusting readable bytes',()=>{
  const directory=root(),f=fixture(),file=path.join(directory,profile.id,'agent-terminal-journal.json');
  const io={...fs,fsyncSync:(fd:number)=>{if(fs.fstatSync(fd).isDirectory()&&fs.existsSync(file))throw new Error('Controlled directory sync failure');fs.fsyncSync(fd);}} as typeof fs;
  const uncertain=new TerminalTaskJournal(directory,{io});expect(()=>uncertain.prepare(profile,f.prepared)).toThrow('directory sync');
  expect(fs.existsSync(file)).toBe(true);
  expect(()=>uncertain.prepare(profile,f.prepared)).toThrow('directory sync');
  const retry=new TerminalTaskJournal(directory);retry.prepare(profile,f.prepared);expect(retry.list(profile).records).toHaveLength(1);
 });
 it('separates profiles and removes primary, backup and owned interrupted temporary files on explicit deletion',()=>{
  const directory=root(),journal=new TerminalTaskJournal(directory),f=fixture();journal.prepare(profile,f.prepared);journal.finalize(profile,f.result);
  expect(journal.list({...profile,id:'profile-two',partition:'persist:profile-two'}).records).toEqual([]);
  const profileDirectory=path.join(directory,profile.id);fs.writeFileSync(path.join(profileDirectory,'agent-terminal-journal.json.00000000-0000-0000-0000-000000000000.tmp'),'incomplete');fs.writeFileSync(path.join(profileDirectory,'unrelated.json'),'keep');
  journal.deleteAll(profile);expect(journal.list(profile).records).toEqual([]);expect(fs.readdirSync(profileDirectory)).toEqual(['unrelated.json']);
 });
 it.each(['pending','uncertain'] as const)('does not expire or evict a reconciled but unresolved %s goal',goal=>{
  const context={...profile,partition:'private:pending-capacity'};let now=1;
  const journal=new TerminalTaskJournal(root(),{clock:()=>now}),f=fixture('pending-task');journal.prepare(context,f.prepared);journal.finalize(context,{...f.result,goal,taskStatus:'Suspended'});
  now+=31*24*60*60*1000;
  for(let index=1;index<128;index++)journal.prepare(context,fixture(`still-pending-${index}`).prepared);
  expect(journal.list(context).records[0]).toMatchObject({result:{goal}});
  expect(()=>journal.prepare(context,fixture('must-not-evict').prepared)).toThrow('capacity');
  expect(journal.list(context).records).toHaveLength(128);
 });
 it('retains unresolved preparations, bounds capacity and prunes expired reconciled records in both generations',()=>{
  const directory=root();let now=100;const journal=new TerminalTaskJournal(directory,{clock:()=>now}),old=fixture('old-task');journal.prepare(profile,old.prepared);journal.finalize(profile,old.result);journal.acknowledge(profile,{id:journal.list(profile).records[0].id,evidenceSha256:old.result.evidenceSha256});
  now+=31*24*60*60*1000;const current=fixture('current-task');journal.prepare(profile,current.prepared);
  expect(journal.list(profile).records.map(row=>row.prepared.scope.task_id)).toEqual(['current-task']);
  const file=path.join(directory,profile.id,'agent-terminal-journal.json');expect(fs.readFileSync(file+'.bak','utf8')).not.toContain('old-task');
  for(let index=1;index<128;index++)journal.prepare(profile,fixture(`bounded-${index}`).prepared);
  expect(()=>journal.prepare(profile,fixture('overflow').prepared)).toThrow('capacity');expect(journal.list(profile).records).toHaveLength(128);
 });
 it('acknowledges only a matching reconciled result and reconfirms exact retries without changing task state',()=>{
  const journal=new TerminalTaskJournal(root()),f=fixture();journal.prepare(profile,f.prepared);const id=journal.list(profile).records[0].id;
  expect(()=>journal.acknowledge(profile,{id,evidenceSha256:f.result.evidenceSha256})).toThrow('matching');journal.finalize(profile,f.result);
  expect(()=>journal.acknowledge(profile,{id,evidenceSha256:'c'.repeat(64)})).toThrow('matching');
  expect(()=>journal.acknowledge(profile,{id,evidenceSha256:f.result.evidenceSha256,profileId:'other'} as any)).toThrow('Invalid');
  journal.acknowledge(profile,{id,evidenceSha256:f.result.evidenceSha256});const row=journal.list(profile).records[0];expect(row.acknowledgedAtMs).not.toBeNull();expect(row.result).toEqual(f.result);
  journal.acknowledge(profile,{id,evidenceSha256:f.result.evidenceSha256});expect(journal.list(profile).records[0]).toEqual(row);
 });
 it('does not expire or evict completed results which have not been acknowledged',()=>{
  let now=1;const journal=new TerminalTaskJournal(root(),{clock:()=>now}),context={...profile,partition:'private:unread'},f=fixture('unread-result');journal.prepare(context,f.prepared);journal.finalize(context,f.result);
  now+=31*24*60*60*1000;for(let i=1;i<128;i++)journal.prepare(context,fixture(`unread-capacity-${i}`).prepared);
  expect(()=>journal.prepare(context,fixture('overflow').prepared)).toThrow('capacity');expect(journal.list(context).records[0].result?.goal).toBe('complete');
  journal.acknowledge(context,{id:journal.list(context).records[0].id,evidenceSha256:f.result.evidenceSha256});journal.prepare(context,fixture('after-read').prepared);expect(journal.list(context).records).toHaveLength(128);expect(journal.list(context).records.some(row=>row.prepared.scope.task_id==='unread-result')).toBe(false);
 });
 it('keeps an acknowledged pending goal pinned rather than converting reading into task completion',()=>{
  const context={...profile,partition:'private:pending-read'},journal=new TerminalTaskJournal(root()),f=fixture();journal.prepare(context,f.prepared);journal.finalize(context,{...f.result,goal:'pending',taskStatus:'Suspended'});
  journal.acknowledge(context,{id:journal.list(context).records[0].id,evidenceSha256:f.result.evidenceSha256});for(let i=1;i<128;i++)journal.prepare(context,fixture(`pending-capacity-${i}`).prepared);
  expect(()=>journal.prepare(context,fixture('overflow').prepared)).toThrow('capacity');expect(journal.list(context).records[0].result).toMatchObject({goal:'pending',taskStatus:'Suspended'});
 });
 it('reads valid v1 as unread and commits v2 with an exact legacy backup on acknowledgement',()=>{
  const directory=root(),journal=new TerminalTaskJournal(directory),f=fixture();journal.prepare(profile,f.prepared);journal.finalize(profile,f.result);
  const file=path.join(directory,profile.id,'agent-terminal-journal.json'),current=JSON.parse(fs.readFileSync(file,'utf8'));
  const snapshot={schemaVersion:1,profileId:current.profileId,sequence:current.sequence,records:current.records.map((row:any)=>Object.fromEntries(Object.entries(row).filter(([key])=>key!=='acknowledgedAtMs')))};
  const canonical=(value:any):any=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
  const bytes=JSON.stringify({...snapshot,sha256:createHash('sha256').update(JSON.stringify(canonical(snapshot))).digest('hex')});fs.writeFileSync(file,bytes);
  const reloaded=new TerminalTaskJournal(directory);expect(reloaded.list(profile).records[0].acknowledgedAtMs).toBeNull();expect(fs.readFileSync(file,'utf8')).toBe(bytes);
  const io={...fs,renameSync:(from:fs.PathLike,to:fs.PathLike)=>{if(String(to)===file)throw new Error('Controlled migration interruption');fs.renameSync(from,to);}} as typeof fs;
  expect(()=>new TerminalTaskJournal(directory,{io}).acknowledge(profile,{id:current.records[0].id,evidenceSha256:f.result.evidenceSha256})).toThrow('migration interruption');expect(fs.readFileSync(file,'utf8')).toBe(bytes);expect(reloaded.list(profile).records[0].acknowledgedAtMs).toBeNull();
  reloaded.acknowledge(profile,{id:current.records[0].id,evidenceSha256:f.result.evidenceSha256});expect(JSON.parse(fs.readFileSync(file,'utf8')).schemaVersion).toBe(2);expect(fs.readFileSync(file+'.bak','utf8')).toBe(bytes);
  fs.writeFileSync(file,'{corrupt');expect(reloaded.list(profile)).toMatchObject({recoveredFromBackup:true,records:[{acknowledgedAtMs:null}]});
 });
 it('retains the previous unread result if acknowledgement replacement fails',()=>{
  const directory=root(),f=fixture(),backend=new TerminalTaskJournal(directory);backend.prepare(profile,f.prepared);backend.finalize(profile,f.result);
  const io={...fs,renameSync:(from:fs.PathLike,to:fs.PathLike)=>{if(String(to).endsWith('agent-terminal-journal.json'))throw new Error('Controlled acknowledgement fault');fs.renameSync(from,to);}} as typeof fs;
  const reference={id:backend.list(profile).records[0].id,evidenceSha256:f.result.evidenceSha256};expect(()=>new TerminalTaskJournal(directory,{io}).acknowledge(profile,reference)).toThrow('acknowledgement fault');
  expect(backend.list(profile).records[0].acknowledgedAtMs).toBeNull();backend.acknowledge(profile,reference);expect(backend.list(profile).records[0].acknowledgedAtMs).not.toBeNull();
 });

 it('reconfirms acknowledgement durability after a post-rename directory sync failure',()=>{
  const directory=root(),backend=new TerminalTaskJournal(directory),f=fixture();backend.prepare(profile,f.prepared);backend.finalize(profile,f.result);
  const file=path.join(directory,profile.id,'agent-terminal-journal.json'),reference={id:backend.list(profile).records[0].id,evidenceSha256:f.result.evidenceSha256};let replaced=false;
  const io={...fs,renameSync:(from:fs.PathLike,to:fs.PathLike)=>{fs.renameSync(from,to);if(String(to)===file)replaced=true;},fsyncSync:(fd:number)=>{if(replaced&&fs.fstatSync(fd).isDirectory())throw new Error('Controlled acknowledgement sync failure');fs.fsyncSync(fd);}} as typeof fs;
  const uncertain=new TerminalTaskJournal(directory,{io});expect(()=>uncertain.acknowledge(profile,reference)).toThrow('sync failure');expect(backend.list(profile).records[0].acknowledgedAtMs).not.toBeNull();
  expect(()=>uncertain.acknowledge(profile,reference)).toThrow('sync failure');backend.acknowledge(profile,reference);
 });

});

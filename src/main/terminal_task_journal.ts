import { isTerminalResultAcknowledgement, type TerminalResultAcknowledgement } from '../tools/terminal_task_results';
import fs from 'fs';
import path from 'path';
import { createHash, randomUUID } from 'crypto';
import { isValidProfileId, type ProfileContext } from '../profiles/schemas';
import { isBrowserToolScope, browserToolCommandDigest } from '../tools/browser_task_contracts';
import { terminalWindowCloseDigest } from '../tools/terminal_window_close';
import type { TerminalWindowCloseReceipt } from '../core/rust_sidecar_client';
import type { TerminalReconciliationReceipt } from '../core/terminal_window_reconciliation';

type Prepared = Pick<TerminalReconciliationReceipt, 'scope' | 'actionId' | 'commandSha256' | 'stepCount'> & { evidenceSha256: string };
export interface TerminalJournalRecord {
  id: string; createdAtMs: number; updatedAtMs: number; stage: 'prepared' | 'reconciled';
  prepared: Prepared; result: TerminalReconciliationReceipt | null; acknowledgedAtMs: number | null;
}
interface Snapshot { schemaVersion: 2; profileId: string; sequence: number; records: TerminalJournalRecord[] }
interface Envelope extends Snapshot { sha256: string }
export class TerminalJournalVersionError extends Error {}
export class TerminalJournalDataError extends Error {}
export class TerminalJournalPathError extends TerminalJournalDataError {}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const keys = (v: Record<string, unknown>, names: string[]) => Object.keys(v).length === names.length && names.every(key => Object.hasOwn(v,key));
const integer = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const opaque = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) : object(v) ? Object.fromEntries(Object.keys(v).sort().map(key => [key,canonical(v[key])])) : v;
const digest = (v: unknown): string => createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
function safeScope(v: unknown): boolean {
  return isBrowserToolScope(v) && [v.task_id,v.profile_id,v.window_id,v.tab_id].every(opaque);
}
function validPrepared(v: unknown, profileId: string): v is Prepared {
  return object(v) && keys(v,['scope','actionId','commandSha256','evidenceSha256','stepCount']) && safeScope(v.scope) &&
    (v.scope as Prepared['scope']).profile_id === profileId && opaque(v.actionId) && hash(v.commandSha256) && hash(v.evidenceSha256) && integer(v.stepCount) && v.stepCount <= 0xffff_ffff;
}
function validResult(v: unknown, prepared: Prepared): v is TerminalReconciliationReceipt {
  return object(v) && keys(v,['schemaVersion','scope','actionId','commandSha256','evidenceSha256','closed','operationalStatus','effect','impact','goal','taskStatus','stepCount']) &&
    v.schemaVersion === 1 && safeScope(v.scope) && digest(v.scope) === digest(prepared.scope) && v.actionId === prepared.actionId && v.commandSha256 === prepared.commandSha256 &&
    hash(v.evidenceSha256) && typeof v.closed === 'boolean' && v.operationalStatus === (v.closed ? 'succeeded' : 'unknown') &&
    ['confirmed','not_confirmed','uncertain'].includes(v.effect as string) && ['nonblocking','requires_adaptation','error_or_blocked','uncertain'].includes(v.impact as string) &&
    ['complete','pending','uncertain'].includes(v.goal as string) && v.taskStatus === (v.goal === 'complete' ? 'Completed' : 'Suspended') &&
    (v.effect !== 'confirmed' || v.closed) && (v.goal !== 'complete' || v.closed && v.effect === 'confirmed') && v.stepCount === prepared.stepCount;
}
function completed(record: TerminalJournalRecord): boolean { return record.stage === 'reconciled' && record.result?.goal === 'complete' && record.acknowledgedAtMs !== null; }
function recordId(prepared: Pick<Prepared,'scope'|'actionId'|'commandSha256'>): string { return digest([prepared.scope,prepared.actionId,prepared.commandSha256]); }
function validate(snapshot: unknown, profileId: string): snapshot is Snapshot {
  if (!object(snapshot) || !keys(snapshot,['schemaVersion','profileId','sequence','records']) || snapshot.schemaVersion !== 2 || snapshot.profileId !== profileId ||
      !integer(snapshot.sequence) || !Array.isArray(snapshot.records) || snapshot.records.length > 128) return false;
  const ids = new Set<string>();
  return snapshot.records.every(row => {
    if (!object(row) || !keys(row,['id','createdAtMs','updatedAtMs','stage','prepared','result','acknowledgedAtMs']) || !validPrepared(row.prepared,profileId) || row.id !== recordId(row.prepared) ||
        !(row.acknowledgedAtMs===null||integer(row.acknowledgedAtMs)&&integer(row.updatedAtMs)&&row.acknowledgedAtMs>=row.updatedAtMs&&row.stage==='reconciled') || !integer(row.createdAtMs) || !integer(row.updatedAtMs) || row.updatedAtMs < row.createdAtMs || ids.has(row.id as string)) return false;
    ids.add(row.id as string);
    return row.stage === 'prepared' ? row.result === null : row.stage === 'reconciled' && validResult(row.result,row.prepared);
  });
}

/** Strip content-bearing state before crossing a worker boundary. Validation performs no I/O. */
export function projectTerminalJournalPreparation(profileId: string, receipt: TerminalWindowCloseReceipt): TerminalWindowCloseReceipt {
    const prepared: Prepared = {scope:structuredClone(receipt.scope),actionId:receipt.action_id,commandSha256:receipt.command_sha256,evidenceSha256:receipt.evidence_sha256,stepCount:receipt.state?.step_count};
    if (receipt.schema_version!==1 || receipt.stage!=='prepared' || receipt.closed!==false || receipt.state?.status!=='Executing' || receipt.state.task_id!==receipt.scope.task_id || !validPrepared(prepared,profileId) ||
        prepared.commandSha256!==browserToolCommandDigest({tool:'tab_close',tab_id:prepared.scope.tab_id}) || prepared.evidenceSha256!==terminalWindowCloseDigest({schema_version:1,before:prepared.scope,action_id:prepared.actionId,command_sha256:prepared.commandSha256,state:{kind:'window_close_prepared',tab_ids:[prepared.scope.tab_id],active_tab_id:prepared.scope.tab_id}})) throw new TerminalJournalDataError('Invalid terminal preparation receipt');
    return {schema_version:1,scope:prepared.scope,action_id:prepared.actionId,command_sha256:prepared.commandSha256,
      evidence_sha256:prepared.evidenceSha256,stage:'prepared',closed:false,
      state:{task_id:prepared.scope.task_id,status:'Executing',step_count:prepared.stepCount,active_url:'',last_action:null,error_message:null}};
}
export function projectTerminalJournalResult(profileId: string, receipt: TerminalReconciliationReceipt): TerminalReconciliationReceipt {
  const prepared={scope:receipt.scope,actionId:receipt.actionId,commandSha256:receipt.commandSha256,evidenceSha256:receipt.evidenceSha256,stepCount:receipt.stepCount};
  if(!validPrepared(prepared,profileId)||!validResult(receipt,prepared))throw new TerminalJournalDataError('Invalid terminal result metadata');
  return structuredClone(receipt);
}

/** Stable historical result identity, shared with the volatile continuation index. */
export function terminalJournalResultId(receipt: TerminalReconciliationReceipt): string {
  const safe = projectTerminalJournalResult(receipt.scope.profile_id, receipt);
  return recordId({ scope: safe.scope, actionId: safe.actionId, commandSha256: safe.commandSha256 });
}

/** Accepted Rust metadata only; never an execution authority or a general task checkpoint.
 * Private partitions are served before any filesystem method is called. */
export class TerminalTaskJournal {
  #root: string;
  #io: typeof fs;
  #clock: () => number;
  #private = new Map<string, Snapshot>();
  constructor(rootDirectory: string, options: { io?: typeof fs; clock?: () => number } = {}) {
    if (!path.isAbsolute(rootDirectory)) throw new TerminalJournalDataError('Terminal journal root must be absolute');
    this.#root = rootDirectory; this.#io = options.io ?? fs; this.#clock = options.clock ?? Date.now;
  }
  toJSON(): undefined { return undefined; }
  #mode(context: ProfileContext, deleting = false): 'private' | 'normal' {
    if (!context || !isValidProfileId(context.id) || !(context.status === 'active' || deleting && ['pending-deletion','deleted'].includes(context.status))) throw new TerminalJournalDataError('Terminal profile is unavailable');
    if (context.partition.startsWith('private:') && context.partition.length > 8) return 'private';
    if (context.partition.startsWith('persist:') && context.partition.length > 8) return 'normal';
    throw new TerminalJournalDataError('Terminal partition is unclassified');
  }
  #privateKey(context: ProfileContext): string { return JSON.stringify([context.id,context.partition]); }
  #paths(context: ProfileContext) {
    if (!this.#io.existsSync(this.#root) || this.#io.lstatSync(this.#root).isSymbolicLink() || !this.#io.lstatSync(this.#root).isDirectory()) throw new TerminalJournalPathError('Terminal journal root is unavailable');
    const directory = path.join(this.#root,context.id), file = path.join(directory,'agent-terminal-journal.json');
    if (this.#io.existsSync(directory) && this.#io.lstatSync(directory).isSymbolicLink()) throw new TerminalJournalPathError('Terminal profile directory is unsafe');
    return {directory,file,backup:file+'.bak'};
  }
  #readFile(file: string, profileId: string): {snapshot:Snapshot; legacyBackup?:string} | null {
    if (!this.#io.existsSync(file)) return null;
    if (this.#io.lstatSync(file).isSymbolicLink()) throw new TerminalJournalPathError('Terminal journal path is unsafe');
    const descriptor = this.#io.openSync(file,fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    let value: unknown;let bytes='';
    try {
      const stat=this.#io.fstatSync(descriptor);
      if (!stat.isFile() || stat.size > 2*1024*1024) throw new TerminalJournalDataError('Terminal journal exceeds its bound');
      bytes=this.#io.readFileSync(descriptor,'utf8');value=JSON.parse(bytes);
    } finally { this.#io.closeSync(descriptor); }
    if (object(value) && value.schemaVersion !== 1 && value.schemaVersion !== 2) throw new TerminalJournalVersionError('Unsupported terminal journal version');
    if (!object(value) || !keys(value,['schemaVersion','profileId','sequence','records','sha256']) || !hash(value.sha256)) throw new TerminalJournalDataError('Invalid terminal journal envelope');
    const {sha256,...snapshot}=value;
    if(digest(snapshot)!==sha256)throw new TerminalJournalDataError('Invalid terminal journal data');
    if(snapshot.schemaVersion===1){
      if(!Array.isArray(snapshot.records)||snapshot.records.some(row=>!object(row)||!keys(row,['id','createdAtMs','updatedAtMs','stage','prepared','result'])))throw new TerminalJournalDataError('Invalid legacy terminal journal data');
      const migrated={...snapshot,schemaVersion:2,records:snapshot.records.map(row=>({...row,acknowledgedAtMs:null}))};
      if(!validate(migrated,profileId))throw new TerminalJournalDataError('Invalid legacy terminal journal data');
      return{snapshot:migrated,legacyBackup:bytes};
    }
    if(!validate(snapshot,profileId))throw new TerminalJournalDataError('Invalid terminal journal data');
    return{snapshot};
  }
  #load(context: ProfileContext): {snapshot: Snapshot; recovered: boolean; legacyBackup?: string} {
    const empty = (): Snapshot => ({schemaVersion:2,profileId:context.id,sequence:0,records:[]});
    if (this.#mode(context)==='private') return {snapshot:structuredClone(this.#private.get(this.#privateKey(context))??empty()),recovered:false};
    const {file,backup}=this.#paths(context);
    try {
      const snapshot=this.#readFile(file,context.id);
      if (snapshot) return {...snapshot,recovered:false};
      const prior=this.#readFile(backup,context.id);
      return prior?{...prior,recovered:true}:{snapshot:empty(),recovered:false};
    } catch(error) {
      if (error instanceof TerminalJournalVersionError || error instanceof TerminalJournalPathError) throw error;
      const prior=this.#readFile(backup,context.id);
      if (!prior) throw new TerminalJournalDataError('Terminal journal recovery unavailable');
      return {...prior,recovered:true};
    }
  }
  #syncDirectory(directory: string): void {
    // Node does not expose FlushFileBuffers for directory handles on Windows.
    // File fsync and atomic replacement still apply there; native durability is a separate gate.
    if (process.platform==='win32') return;
    const descriptor=this.#io.openSync(directory,fs.constants.O_RDONLY);
    try {this.#io.fsyncSync(descriptor);} finally {this.#io.closeSync(descriptor);}
  }
  #replace(file: string, data: string): void {
    if (this.#io.existsSync(file) && this.#io.lstatSync(file).isSymbolicLink()) throw new TerminalJournalPathError('Terminal journal path is unsafe');
    const temporary=file+'.'+randomUUID()+'.tmp';let descriptor: number | undefined;
    try {
      descriptor=this.#io.openSync(temporary,'wx',0o600);this.#io.writeFileSync(descriptor,data,'utf8');this.#io.fsyncSync(descriptor);this.#io.closeSync(descriptor);descriptor=undefined;
      this.#io.renameSync(temporary,file);this.#syncDirectory(path.dirname(file));
    } finally {
      if (descriptor!==undefined) this.#io.closeSync(descriptor);
      if (this.#io.existsSync(temporary)) this.#io.unlinkSync(temporary);
    }
  }
  #save(context: ProfileContext, snapshot: Snapshot, previous: Snapshot, recovered: boolean, legacyBackup?: string): void {
    if (!validate(snapshot,context.id)) throw new TerminalJournalDataError('Invalid terminal journal transaction');
    if (this.#mode(context)==='private') {this.#private.set(this.#privateKey(context),structuredClone(snapshot));return;}
    const {directory,file,backup}=this.#paths(context);const created=!this.#io.existsSync(directory);this.#io.mkdirSync(directory,{recursive:true,mode:0o700});if(created)this.#syncDirectory(this.#root);
    const retained={...previous,records:previous.records.filter(row=>!completed(row)||(row.acknowledgedAtMs??row.updatedAtMs)>=this.#now()-30*24*60*60*1000)};
    if (this.#io.existsSync(file) && !recovered) this.#replace(backup,legacyBackup??JSON.stringify({...retained,sha256:digest(retained)} satisfies Envelope));
    this.#replace(file,JSON.stringify({...snapshot,sha256:digest(snapshot)} satisfies Envelope));
    this.#syncDirectory(this.#root);
  }
  #now(): number { const now=this.#clock();if(!integer(now))throw new TerminalJournalDataError('Invalid terminal journal clock');return now; }
  list(context: ProfileContext): {records: TerminalJournalRecord[]; recoveredFromBackup: boolean} {
    const {snapshot,recovered}=this.#load(context);return {records:structuredClone(snapshot.records),recoveredFromBackup:recovered};
  }
  prepare(context: ProfileContext, receipt: TerminalWindowCloseReceipt): void {
    this.#mode(context);
    const accepted=projectTerminalJournalPreparation(context.id,receipt);
    const prepared: Prepared = {scope:accepted.scope,actionId:accepted.action_id,commandSha256:accepted.command_sha256,evidenceSha256:accepted.evidence_sha256,stepCount:accepted.state.step_count};
    const loaded=this.#load(context),snapshot=structuredClone(loaded.snapshot),id=recordId(prepared),existing=snapshot.records.find(row=>row.id===id);
    if (existing) {if(existing.stage!=='prepared'||digest(existing.prepared)!==digest(prepared))throw new TerminalJournalDataError('Terminal preparation cannot replace an accepted transaction');this.#save(context,snapshot,loaded.snapshot,loaded.recovered,loaded.legacyBackup);return;}
    const now=this.#now();snapshot.records=snapshot.records.filter(row=>!completed(row)||(row.acknowledgedAtMs??row.updatedAtMs)>=now-30*24*60*60*1000);
    while(snapshot.records.length>=128){const index=snapshot.records.findIndex(completed);if(index<0)throw new TerminalJournalDataError('Terminal journal capacity reached');snapshot.records.splice(index,1);}
    snapshot.records.push({id,createdAtMs:now,updatedAtMs:now,stage:'prepared',prepared,result:null,acknowledgedAtMs:null});snapshot.sequence++;
    this.#save(context,snapshot,loaded.snapshot,loaded.recovered,loaded.legacyBackup);
  }
  finalize(context: ProfileContext, receipt: TerminalReconciliationReceipt): void {
    const loaded=this.#load(context),snapshot=structuredClone(loaded.snapshot),row=snapshot.records.find(item=>item.id===recordId(receipt));
    if (!row || !validResult(receipt,row.prepared)) throw new TerminalJournalDataError('Terminal result lacks matching durable preparation');
    if (row.result) {if(digest(row.result)!==digest(receipt))throw new TerminalJournalDataError('Terminal result cannot be rewritten');this.#save(context,snapshot,loaded.snapshot,loaded.recovered,loaded.legacyBackup);return;}
    row.result=structuredClone(receipt);row.stage='reconciled';row.updatedAtMs=Math.max(row.createdAtMs,this.#now());snapshot.sequence++;
    this.#save(context,snapshot,loaded.snapshot,loaded.recovered,loaded.legacyBackup);
  }
  acknowledge(context: ProfileContext, reference: TerminalResultAcknowledgement): void {
    if(!isTerminalResultAcknowledgement(reference))throw new TerminalJournalDataError('Invalid terminal acknowledgement');
    const loaded=this.#load(context),snapshot=structuredClone(loaded.snapshot),row=snapshot.records.find(item=>item.id===reference.id);
    if(!row?.result||row.stage!=='reconciled'||row.result.evidenceSha256!==reference.evidenceSha256)throw new TerminalJournalDataError('Terminal acknowledgement lacks matching result');
    if(row.acknowledgedAtMs===null){row.acknowledgedAtMs=Math.max(row.updatedAtMs,this.#now());snapshot.sequence++;}
    this.#save(context,snapshot,loaded.snapshot,loaded.recovered,loaded.legacyBackup);
  }
  forgetPrivateRecord(context: ProfileContext, reference: Pick<Prepared,'scope'|'actionId'|'commandSha256'>): void {
    if(this.#mode(context,true)!=='private' || !safeScope(reference.scope) || reference.scope.profile_id!==context.id || !opaque(reference.actionId) || !hash(reference.commandSha256)) throw new TerminalJournalDataError('Invalid private terminal journal reference');
    const key=this.#privateKey(context),snapshot=this.#private.get(key);if(!snapshot)return;
    const records=snapshot.records.filter(row=>row.id!==recordId(reference));
    if(records.length===snapshot.records.length)return;
    if(!records.length){this.#private.delete(key);return;}
    const next={...snapshot,sequence:snapshot.sequence+1,records};if(!validate(next,context.id))throw new TerminalJournalDataError('Invalid private terminal cleanup');this.#private.set(key,next);
  }
  discardPrivate(context: ProfileContext): void {
    if(this.#mode(context,true)!=='private')throw new TerminalJournalDataError('Expected private terminal journal');
    this.#private.delete(this.#privateKey(context));
  }
  deleteAll(context: ProfileContext): void {
    if(this.#mode(context,true)==='private'){this.#private.delete(this.#privateKey(context));return;}
    const {directory,file,backup}=this.#paths(context);
    const temporary=this.#io.existsSync(directory)?this.#io.readdirSync(directory).filter(name=>/^agent-terminal-journal\.json(?:\.bak)?\.[a-f0-9-]{36}\.tmp$/.test(name)).map(name=>path.join(directory,name)):[];
    for(const target of [...temporary,backup,file])if(this.#io.existsSync(target)){if(this.#io.lstatSync(target).isSymbolicLink())throw new TerminalJournalPathError('Terminal journal path is unsafe');this.#io.unlinkSync(target);this.#syncDirectory(directory);}
  }
}

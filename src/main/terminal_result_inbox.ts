import type { ProfileContext } from '../profiles/schemas';
import type { AsyncTerminalTaskJournal } from './async_terminal_task_journal';
import type { TerminalReconciliationReceipt } from '../core/terminal_window_reconciliation';
import { projectTerminalJournalResult, type TerminalJournalRecord } from './terminal_task_journal';
import { isTerminalResultAcknowledgement, type TerminalResultAcknowledgement, type TerminalTaskResult } from '../tools/terminal_task_results';

type Journal = Pick<AsyncTerminalTaskJournal,'list'|'acknowledge'>;
type PrivateInbox = {items:Map<string,TerminalTaskResult>; acknowledged:Set<string>};
function project(row:TerminalJournalRecord):TerminalTaskResult {
  if(!row.result||row.stage!=='reconciled')throw new Error('Terminal result unavailable');
  return{id:row.id,evidenceSha256:row.result.evidenceSha256,goal:row.result.goal,effect:row.result.effect,closed:row.result.closed,updatedAtMs:row.updatedAtMs};
}
/** Normal inbox is the journal itself. Private projections live only until their session ends. */
export class TerminalResultInbox {
  #private=new Map<string,PrivateInbox>();
  #closed=false;
  constructor(private journal:Journal,private isCurrent:(context:ProfileContext)=>boolean,private notify:(context:ProfileContext)=>void){}
  #assert(context:ProfileContext):void{if(this.#closed||context.status!=='active'||!this.isCurrent(context))throw new Error('Terminal result context unavailable');}
  #key(context:ProfileContext):string{return JSON.stringify([context.id,context.partition]);}
  assertCapacity(context:ProfileContext):void{
    this.#assert(context);
    if(context.partition.startsWith('private:')&&(this.#private.get(this.#key(context))?.items.size??0)>=128)throw new Error('Terminal result inbox capacity reached');
  }
  async publish(context:ProfileContext,receipt:TerminalReconciliationReceipt,signal:AbortSignal):Promise<void>{
    this.#assert(context);if(signal.aborted)throw new Error('Terminal result delivery expired');
    const safe=projectTerminalJournalResult(context.id,receipt),snapshot=await this.journal.list(context);
    this.#assert(context);if(signal.aborted)throw new Error('Terminal result delivery expired');
    const fields=['schemaVersion','actionId','commandSha256','evidenceSha256','closed','operationalStatus','effect','impact','goal','taskStatus','stepCount'] as const;
    const scopeFields=['task_id','profile_id','window_id','tab_id','objective_revision','generation','observation_fingerprint'] as const;
    const row=snapshot.records.find(candidate=>candidate.result&&fields.every(key=>candidate.result![key]===safe[key])&&scopeFields.every(key=>candidate.result!.scope[key]===safe.scope[key]));
    if(!row)throw new Error('Terminal result lacks committed receipt');
    if(context.partition.startsWith('private:')){
      const key=this.#key(context),box=this.#private.get(key)??{items:new Map<string,TerminalTaskResult>(),acknowledged:new Set<string>()};
      if(!box.acknowledged.has(JSON.stringify([row.id,safe.evidenceSha256]))){
        if(!box.items.has(row.id)&&box.items.size>=128)throw new Error('Terminal result inbox capacity reached');
        box.items.set(row.id,project(row));
      }
      this.#private.set(key,box);
    }
    this.#assert(context);if(signal.aborted)throw new Error('Terminal result delivery expired');
    // A notification carries no task data. Fetch remains sender/profile scoped.
    this.notify(context);
  }
  async list(context:ProfileContext):Promise<{items:TerminalTaskResult[];recoveredFromBackup:boolean}>{
    this.#assert(context);
    if(context.partition.startsWith('private:'))return{items:structuredClone([...this.#private.get(this.#key(context))?.items.values()??[]]).sort((a,b)=>b.updatedAtMs-a.updatedAtMs),recoveredFromBackup:false};
    const snapshot=await this.journal.list(context);this.#assert(context);
    return{items:snapshot.records.filter(row=>row.stage==='reconciled'&&row.result&&row.acknowledgedAtMs===null).map(project).sort((a,b)=>b.updatedAtMs-a.updatedAtMs),recoveredFromBackup:snapshot.recoveredFromBackup};
  }
  async acknowledge(context:ProfileContext,reference:TerminalResultAcknowledgement):Promise<void>{
    this.#assert(context);if(!isTerminalResultAcknowledgement(reference))throw new Error('Invalid terminal result acknowledgement');
    if(context.partition.startsWith('private:')){
      const box=this.#private.get(this.#key(context)),key=JSON.stringify([reference.id,reference.evidenceSha256]);
      if(box?.acknowledged.has(key))return;
      if(box?.items.get(reference.id)?.evidenceSha256!==reference.evidenceSha256)throw new Error('Terminal result unavailable');
      box.items.delete(reference.id);box.acknowledged.add(key);
      while(box.acknowledged.size>256)box.acknowledged.delete(box.acknowledged.values().next().value!);
    }else{await this.journal.acknowledge(context,structuredClone(reference));this.#assert(context);}
    this.notify(context);
  }
  discardPrivate(context:ProfileContext):void{if(!context.partition.startsWith('private:'))throw new Error('Expected private result context');this.#private.delete(this.#key(context));}
  discardProfile(profileId:string):void{for(const key of this.#private.keys())if((JSON.parse(key) as string[])[0]===profileId)this.#private.delete(key);}
  close():void{this.#closed=true;this.#private.clear();}
}

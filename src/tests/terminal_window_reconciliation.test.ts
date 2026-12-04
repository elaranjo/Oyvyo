import { describe, it, expect, vi } from 'vitest';
import { reconcileTerminalWindow } from '../core/terminal_window_reconciliation';
import { terminalWindowCloseDigest, type TerminalWindowCloseEvidence } from '../tools/terminal_window_close';
const evidence: TerminalWindowCloseEvidence = {schema_version:1,before:{task_id:'task',profile_id:'profile',window_id:'window',tab_id:'tab',objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)},action_id:'close',command_sha256:'b'.repeat(64),state:{kind:'window_close_observed',tab_ids:[],active_tab_id:null,window_destroyed:true,closing_tab_destroyed:true}};
function fixture(responses: unknown[] = [{effect:'confirmed',impact:'nonblocking',uncertainty:null},{status:'complete',next_requirement:null}]) {
  const chat = vi.fn(async (request: { messages: Array<{ content: unknown }> }) => { void request; return {response:JSON.stringify(responses.shift())}; });
  const sidecar = {
    recordTerminalWindowClose: vi.fn(async () => ({closed:true})),
    assessTerminalWindowClose: vi.fn(async (_action: unknown,_evidence: unknown,decision: any) => decision.kind==='effect'
      ? {effect:decision.effect,impact:decision.impact,state:{status:'Executing'}}
      : {status:decision.status,operational_status:'succeeded',state:{status:decision.status==='complete'?'Completed':'Suspended',step_count:1}}),
  };
  const finalize=vi.fn(async()=>{}),controller=new AbortController();
  const options={sidecar:sidecar as any,action:{actionId:'close',actionType:'native_tool',value:'{}'},evidence,objective:'Close the window',expectedOutcome:'Original window closed',beforeSummary:'Public source',reasoning:{chat} as any,timeoutMs:100,signal:controller.signal,isCurrent:()=>true,finalize};
  return {options,sidecar,chat,finalize,controller};
}
describe('native terminal reconciliation',()=>{
  it('includes the bounded typed predicate in both independent assessments',async()=>{
    const f=fixture(),typedExpectation='{"predicate":{"kind":"native_state","state":{"kind":"tab_absent","tab_id":"tab"}}}';
    expect(await reconcileTerminalWindow({...f.options,typedExpectation})).toMatchObject({effect:'confirmed',goal:'complete'});
    const prompts=f.chat.mock.calls.map(call=>String((call[0] as any).messages[0].content));
    expect(prompts).toHaveLength(2);expect(prompts.every(prompt=>prompt.includes('typed_expected_predicate')&&prompt.includes('tab_absent'))).toBe(true);
  });
  it('does not confirm a terminal effect from a truncated typed predicate',async()=>{
    const f=fixture();
    expect(await reconcileTerminalWindow({...f.options,typedExpectation:'x'.repeat(2049)})).toMatchObject({effect:'uncertain',goal:'uncertain',taskStatus:'Suspended'});
    expect(f.sidecar.assessTerminalWindowClose.mock.calls[0][2]).toMatchObject({assessor:'runtime_invalidation',effect:'uncertain'});
  });
  it('assesses effect and original goal separately then finalizes metadata without source content',async()=>{
    const f=fixture(),receipt=await reconcileTerminalWindow(f.options);
    expect(receipt).toMatchObject({closed:true,effect:'confirmed',goal:'complete',taskStatus:'Completed',evidenceSha256:terminalWindowCloseDigest(evidence)});
    expect(f.sidecar.assessTerminalWindowClose.mock.calls.map(call=>call[2].kind)).toEqual(['effect','goal']);
    expect(f.finalize).toHaveBeenCalledWith(receipt,expect.any(AbortSignal));
    expect(JSON.stringify(receipt)).not.toContain('Public source');
    expect(JSON.stringify(receipt)).not.toContain('Close the window');
    expect(JSON.stringify(f.chat.mock.calls)).toContain('No final answer');
  });
  it('preserves an additional missing delivery rather than treating a closed window as an answer',async()=>{
    const next={kind:'action',missing_delivery:'Requested summary was not delivered',next_step:'Produce the summary from a fresh permitted context'};
    const f=fixture([{effect:'confirmed',impact:'nonblocking',uncertainty:null},{status:'pending',next_requirement:next}]);
    f.options.objective='Close the window and provide a summary';
    expect(await reconcileTerminalWindow(f.options)).toMatchObject({goal:'pending',taskStatus:'Suspended'});
    expect(f.sidecar.assessTerminalWindowClose.mock.calls[1][2]).toMatchObject({next_requirement:next});
    expect(JSON.stringify(f.finalize.mock.calls)).not.toContain('Requested summary');
  });
  it('uses an independent external text assessment when local parsing is unavailable',async()=>{
    const f=fixture();f.chat.mockRejectedValue(new Error('Unavailable local assessor'));
    const external=vi.fn(async(prompt:string)=>JSON.stringify(prompt.includes('TERMINAL EFFECT ASSESSMENT')?{effect:'confirmed',impact:'nonblocking',uncertainty:null}:{status:'complete',next_requirement:null}));
    await reconcileTerminalWindow({...f.options,external});
    expect(external).toHaveBeenCalledTimes(2);
    expect(f.sidecar.assessTerminalWindowClose.mock.calls.every(call=>call[2].assessor==='external_reasoning')).toBe(true);
  });
  it('rejects extra model authority fields and prevents completion after an uncertain effect',async()=>{
    const f=fixture([{effect:'confirmed',impact:'nonblocking',uncertainty:null,assessor:'external_reasoning'},{status:'complete',next_requirement:null}]);
    expect(await reconcileTerminalWindow(f.options)).toMatchObject({effect:'uncertain',goal:'uncertain',taskStatus:'Suspended'});
    expect(f.sidecar.assessTerminalWindowClose.mock.calls[0][2]).toMatchObject({assessor:'runtime_invalidation'});
    expect(f.sidecar.assessTerminalWindowClose.mock.calls[1][2]).toMatchObject({status:'uncertain'});
  });
  it('rejects a late model answer after explicit cancellation without promoting receipts',async()=>{
    const f=fixture();f.options.timeoutMs=5000;let resolve!: (value:{response:string})=>void;
    f.chat.mockImplementation(()=>new Promise(done=>{resolve=done;}));
    const pending=reconcileTerminalWindow(f.options);const rejected=expect(pending).rejects.toThrow('cancelled');
    await vi.waitFor(()=>expect(f.chat).toHaveBeenCalledOnce());f.controller.abort();await rejected;
    resolve({response:JSON.stringify({effect:'confirmed',impact:'nonblocking',uncertainty:null})});await Promise.resolve();
    expect(f.sidecar.assessTerminalWindowClose).not.toHaveBeenCalled();expect(f.finalize).not.toHaveBeenCalled();
  });
  it('rejects context invalidation even when a model returns well-formed JSON',async()=>{
    const f=fixture();let current=true;f.options.isCurrent=()=>current;
    f.chat.mockImplementation(async()=>{current=false;return{response:JSON.stringify({effect:'confirmed',impact:'nonblocking',uncertainty:null})};});
    await expect(reconcileTerminalWindow(f.options)).rejects.toThrow('context changed');
    expect(f.sidecar.assessTerminalWindowClose).not.toHaveBeenCalled();
  });
  it('does not report finalized success if the required host finalizer fails',async()=>{
    const f=fixture();f.finalize.mockRejectedValue(new Error('Receipt persistence unavailable'));
    await expect(reconcileTerminalWindow(f.options)).rejects.toThrow('persistence');
    expect(f.sidecar.assessTerminalWindowClose).toHaveBeenCalledTimes(2);
  });
  it('does not confirm an alive original window even if an assessor claims closure',async()=>{
    const f=fixture();f.options.evidence={...evidence,state:{kind:'window_close_observed',tab_ids:['tab'],active_tab_id:'tab',window_destroyed:false,closing_tab_destroyed:false}};
    f.sidecar.recordTerminalWindowClose.mockResolvedValue({closed:false});
    f.sidecar.assessTerminalWindowClose.mockImplementation(async(_action,_evidence,decision:any)=>decision.kind==='effect'
      ? {effect:decision.effect,impact:decision.impact,state:{status:'Executing'}}
      : {status:decision.status,operational_status:'unknown',state:{status:'Suspended',step_count:1}});
    expect(await reconcileTerminalWindow(f.options)).toMatchObject({closed:false,effect:'uncertain',goal:'uncertain',operationalStatus:'unknown'});
  });
  it('bounds an unavailable local assessment and clears its timers after uncertain reconciliation',async()=>{
    vi.useFakeTimers();
    try{
      const f=fixture();f.chat.mockImplementationOnce(()=>new Promise(()=>{}));
      f.chat.mockResolvedValue({response:JSON.stringify({status:'uncertain',next_requirement:null})});
      const pending=reconcileTerminalWindow(f.options);await vi.advanceTimersByTimeAsync(101);
      expect(await pending).toMatchObject({effect:'uncertain',goal:'uncertain',taskStatus:'Suspended'});
      expect(f.finalize).toHaveBeenCalledOnce();expect(vi.getTimerCount()).toBe(0);
    }finally{vi.useRealTimers();}
  });

  it('declares an omitted objective tail and refuses to complete from the shortened objective',async()=>{
    const f=fixture();f.options.objective='Close this window. '+ 'Public requirement '.repeat(1000)+' Produce an additional report.';
    expect(await reconcileTerminalWindow(f.options)).toMatchObject({effect:'confirmed',goal:'uncertain',taskStatus:'Suspended'});
    expect(JSON.stringify(f.chat.mock.calls)).toContain('original_objective_partial');
    expect(f.sidecar.assessTerminalWindowClose.mock.calls[1][2]).toMatchObject({assessor:'runtime_invalidation',status:'uncertain'});
  });

  it.each(['deadline','cancellation'] as const)('invalidates finalizer delivery after %s even when storage resolves late',async mode=>{
    vi.useFakeTimers();
    try{
      const f=fixture();let release!:()=>void;let activeSignal:AbortSignal|undefined,deliveries=0;
      const pending=reconcileTerminalWindow({...f.options,finalize:async(_receipt,signal)=>{
        activeSignal=signal;await new Promise<void>(resolve=>{release=resolve;});if(!signal?.aborted)deliveries++;
      }});
      const rejected=expect(pending).rejects.toThrow(mode==='deadline'?'expired':'cancelled');
      await vi.advanceTimersByTimeAsync(0);expect(activeSignal?.aborted).toBe(false);
      if(mode==='deadline')await vi.advanceTimersByTimeAsync(101);else f.controller.abort();
      await rejected;expect(activeSignal?.aborted).toBe(true);release();await vi.advanceTimersByTimeAsync(0);expect(deliveries).toBe(0);expect(vi.getTimerCount()).toBe(0);
    }finally{vi.useRealTimers();}
  });

});

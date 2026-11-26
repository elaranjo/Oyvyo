import { describe, expect, it, vi } from 'vitest';
import { AgentAssessmentInvalidatedError, withCurrentAgentAssessment } from '../core/agent_assessment_scope';
describe('assessment scope cancellation and settlement', () => {
  it('never starts a request in a stale scope or with an already aborted parent', async () => {
    for (const aborted of [false, true]) {
      const parent = new AbortController(); if (aborted) parent.abort();
      const request = vi.fn(async () => 'late');
      await expect(withCurrentAgentAssessment({ signal: parent.signal, isCurrent: () => aborted, request })).rejects.toBeInstanceOf(AgentAssessmentInvalidatedError);
      expect(request).not.toHaveBeenCalled();
    }
  });
  it('aborts promptly but awaits the actual request settlement before releasing the scope', async () => {
    let current = true, signal!: AbortSignal, release!: (value: string) => void, settled = false;
    const promise = withCurrentAgentAssessment({ signal: new AbortController().signal, isCurrent: () => current,
      request: value => { signal = value; return new Promise<string>(resolve => { release = resolve; }); } });
    void promise.then(() => { settled = true; }, () => { settled = true; });
    current = false;
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    expect(settled).toBe(false); release('late complete');
    await expect(promise).rejects.toBeInstanceOf(AgentAssessmentInvalidatedError);
  });
  it('checks again after a synchronous request changes the context before the poll', async () => {
    let current = true;
    await expect(withCurrentAgentAssessment({ signal: new AbortController().signal, isCurrent: () => current,
      request: async () => { current = false; return 'complete'; } })).rejects.toBeInstanceOf(AgentAssessmentInvalidatedError);
  });
  it('checks synchronously before a fallback rather than relying on the polling tick', async () => {
    let current = true; const fallback = vi.fn();
    await expect(withCurrentAgentAssessment({ signal: new AbortController().signal, isCurrent: () => current,
      request: async (_signal, assertCurrent) => { current = false; assertCurrent(); fallback(); return 'late'; }
    })).rejects.toBeInstanceOf(AgentAssessmentInvalidatedError);
    expect(fallback).not.toHaveBeenCalled();
  });
  it('preserves an ordinary failure and closes the child signal after success or failure', async () => {
    for (const fail of [false, true]) {
      let signal!: AbortSignal; const error = new Error('Provider unavailable');
      const result = withCurrentAgentAssessment({ signal: new AbortController().signal, isCurrent: () => true,
        request: async value => { signal = value; if (fail) throw error; return 'current'; } });
      if (fail) await expect(result).rejects.toBe(error); else await expect(result).resolves.toBe('current');
      expect(signal.aborted).toBe(true);
    }
  });
});

it('retains the first controlled invalidation and stage until a cancelled transport actually settles', async () => {
  let reason: true | 'assessment_activity_changed' | 'assessment_scope_changed' = true;
  let release!: (value: string) => void, signal!: AbortSignal;
  const pending = withCurrentAgentAssessment({ signal: new AbortController().signal, isCurrent: () => reason,
    request: child => { signal = child; return new Promise<string>(resolve => { release = resolve; }); } });
  reason = 'assessment_activity_changed'; await vi.waitFor(() => expect(signal.aborted).toBe(true));
  reason = 'assessment_scope_changed'; release('late success');
  await expect(pending).rejects.toMatchObject({reason:'assessment_activity_changed',stage:'assessment_during_request'});
});
it('labels pre-admission, fallback and after-response invalidation without executing stale work', async () => {
  const signal = new AbortController().signal;
  const request = vi.fn(async () => 'not called');
  await expect(withCurrentAgentAssessment({signal,isCurrent:()=> 'assessment_tab_changed',request})).rejects.toMatchObject({reason:'assessment_tab_changed',stage:'assessment_before_request'});
  expect(request).not.toHaveBeenCalled();
  let current = true; const fallback = vi.fn();
  await expect(withCurrentAgentAssessment({signal,isCurrent:()=>current || 'assessment_objective_changed',request:async(_s,check)=>{current=false;check();fallback();return 'late';}})).rejects.toMatchObject({reason:'assessment_objective_changed',stage:'assessment_before_dispatch'});
  expect(fallback).not.toHaveBeenCalled(); current=true;
  await expect(withCurrentAgentAssessment({signal,isCurrent:()=>current || 'assessment_generation_changed',request:async()=>{current=false;return 'late';}})).rejects.toMatchObject({reason:'assessment_generation_changed',stage:'assessment_after_response'});
});
it('distinguishes parent abort and checker failure without retaining a thrown private message', async () => {
  const parent = new AbortController();parent.abort();
  await expect(withCurrentAgentAssessment({signal:parent.signal,isCurrent:()=>true,request:async()=>''})).rejects.toMatchObject({reason:'assessment_parent_aborted',stage:'assessment_before_request'});
  const failed=withCurrentAgentAssessment({signal:new AbortController().signal,isCurrent:()=>{throw new Error('SYNTHETIC_PRIVATE_SCOPE');},request:async()=>''});
  const error=await failed.catch(e=>e);expect(error.reason).toBe('assessment_check_failed');expect(JSON.stringify(error)).not.toContain('SYNTHETIC_PRIVATE_SCOPE');
});
it('fails closed on unknown truthy callback data and clamps untyped diagnostic constructor arguments', async () => {
  const error = new AgentAssessmentInvalidatedError('SYNTHETIC_PRIVATE_REASON' as any,'SYNTHETIC_PRIVATE_STAGE' as any);
  expect(error).toMatchObject({reason:'assessment_context_changed',stage:'assessment_during_request'});
  expect(JSON.stringify(error)).not.toMatch(/SYNTHETIC_PRIVATE/);
  const request=vi.fn(async()=> 'stale');
  await expect(withCurrentAgentAssessment({signal:new AbortController().signal,isCurrent:()=> 'SYNTHETIC_PRIVATE_CALLBACK' as any,request})).rejects.toMatchObject({reason:'assessment_context_changed'});
  expect(request).not.toHaveBeenCalled();
});

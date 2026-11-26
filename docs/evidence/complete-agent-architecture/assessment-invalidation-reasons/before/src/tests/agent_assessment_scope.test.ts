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

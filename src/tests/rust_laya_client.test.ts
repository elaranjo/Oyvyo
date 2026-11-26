import { describe, expect, it, vi } from 'vitest';
import { RustLayaDecisionClient } from '../ai/rust_laya_client';

describe('RustLayaDecisionClient', () => {
  it('polls the sidecar worker until background warmup is ready', async () => {
    vi.useFakeTimers();
    const getLayaStatus = vi.fn()
      .mockResolvedValueOnce({ state: 'ready', model: 'laya-english', version: 'rev' });
    const sidecar = {
      status: { state: 'ready', capabilities: ['laya.permanent-decision'] },
      prepareLaya: vi.fn().mockResolvedValue({ state: 'loading', model: 'laya-english', version: 'rev' }), getLayaStatus,
    };
    const onProgress = vi.fn();
    const client = new RustLayaDecisionClient(() => sidecar as any, onProgress);
    const result = client.prepare();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(result).resolves.toEqual({ success: true, state: 'ready' });
    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ state: 'loading' }));
    expect(onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'ready' }));
    vi.useRealTimers();
  });

  it('waits for the detached sidecar handshake before preparing Laya', async () => {
    vi.useFakeTimers();
    const sidecar = {
      status: { state: 'starting', capabilities: [] } as { state: string; capabilities: string[] },
      prepareLaya: vi.fn().mockResolvedValue({ state: 'ready', model: 'laya-english', version: 'rev' }),
      getLayaStatus: vi.fn(),
    };
    const onProgress = vi.fn();
    const client = new RustLayaDecisionClient(() => sidecar as any, onProgress);
    const result = client.prepare();

    await vi.advanceTimersByTimeAsync(200);
    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ state: 'warming' }));
    expect(sidecar.prepareLaya).not.toHaveBeenCalled();
    sidecar.status = { state: 'warming', capabilities: ['laya.permanent-decision'] };
    await vi.advanceTimersByTimeAsync(100);

    await expect(result).resolves.toEqual({ success: true, state: 'ready' });
    expect(sidecar.prepareLaya).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('validates and removes implementation diagnostics from the public decision contract', async () => {
    const sidecar = {
      status: { state: 'ready', capabilities: ['laya.permanent-decision'] },
      prepareLaya: vi.fn().mockResolvedValue({ state: 'ready', model: 'laya-english', version: 'rev' }),
      decideWithLaya: vi.fn().mockResolvedValue({
        answers: {
          status: { type: 'choice', choice: 'ready', probabilities: { ready: 0.8, blocked: 0.2 }, confidence: 0.28, rl_agent: { act_probability: 0.5 } },
        },
        usage: { input_tokens: 21 },
        latency_ms: 3.5,
      }),
    };
    const client = new RustLayaDecisionClient(() => sidecar as any);
    await client.prepare();
    const response = await client.decide({
      state: { stage: 'pre-execution' },
      questions: { status: { type: 'choice', instructions: 'Pick status', options: { ready: 'Ready', blocked: 'Blocked' } } },
      instructionLanguage: 'en', gate: 'pre-execution',
    });
    expect(response.answers.status).toEqual({
      type: 'choice', choice: 'ready', probabilities: { ready: 0.8, blocked: 0.2 }, confidence: 0.28,
    });
    expect(response.inputTokens).toBe(21);
    expect(response.latencyMs).toBe(3.5);
  });

  it('reports a missing sidecar as unavailable without throwing from startup preparation', async () => {
    const client = new RustLayaDecisionClient(() => null);
    await expect(client.prepare()).resolves.toEqual({
      success: false, state: 'unavailable', error: 'Rust sidecar is not running',
    });
  });

  it('does not queue an inference while Laya is unavailable so decision gates can fall back immediately', async () => {
    const decideWithLaya = vi.fn();
    const client = new RustLayaDecisionClient(() => ({ decideWithLaya } as any));

    await expect(client.decide({
      state: { stage: 'pre-execution' },
      questions: { status: { type: 'choice', instructions: 'Pick status', options: { ready: 'Ready', blocked: 'Blocked' } } },
      instructionLanguage: 'en', gate: 'pre-execution',
    })).rejects.toThrow('Laya is unavailable');
    expect(decideWithLaya).not.toHaveBeenCalled();
  });
});


it('forwards the caller cancellation signal through the permanent Laya adapter',async()=>{
 const abort=new AbortController(),decideWithLaya=vi.fn(async()=>{abort.abort();throw new DOMException('Model request cancelled','AbortError');});
 const sidecar={status:{state:'ready',capabilities:['laya.permanent-decision']},prepareLaya:vi.fn(async()=>({state:'ready'})),decideWithLaya};
 const client=new RustLayaDecisionClient(()=>sidecar as any);await client.prepare();
 await expect(client.decide({state:{stage:'public'},questions:{},instructionLanguage:'en',gate:'fixture',signal:abort.signal})).rejects.toMatchObject({name:'AbortError'});
 expect(decideWithLaya).toHaveBeenCalledWith({stage:'public'},{},{signal:abort.signal});
});

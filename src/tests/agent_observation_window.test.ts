import { it, expect, vi } from 'vitest';
import { acquireAgentObservation, validateObservationWindow } from '../core/agent_observation_window';
const page = (epoch = 0, id = 'a'.repeat(32)) => ({ documentId: id, documentEpoch: epoch, text: 'Current details' });
it('collects targets between matching body/structure bookends', async () => {
  const calls: string[] = [];
  const result = await acquireAgentObservation({ read: async rich => { calls.push(rich ? 'structure' : 'before'); return page(); },
    targets: async () => { calls.push('targets'); return [1,2]; }, invalidate: () => { calls.push('invalidate'); }, current: () => true,
    signature: value => value.text });
  expect(calls).toEqual(['invalidate','before','targets','structure']);
  expect(result).toMatchObject({ targets: [1,2], window: { status: 'consistent', attempts: 1, target_count: 2 } });
});
it.each(['mutation','document'])('discards %s changes during target capture and retries current evidence', async mode => {
  let read = 0; let target = 0;
  const invalidate = vi.fn();
  const result = await acquireAgentObservation({ read: async () => { read++; return read === 1 ? page() : page(mode === 'mutation' ? 1 : 0, mode === 'document' ? 'b'.repeat(32) : 'a'.repeat(32)); },
    targets: async () => [++target], invalidate, current: () => true, signature: value => value.text });
  expect(result).toMatchObject({ targets: [2], window: { status: 'consistent', attempts: 2 } });
  expect(invalidate).toHaveBeenCalledTimes(3);
});
it('bounds continuously changing pages to three attempts and exports no stale target', async () => {
  let epoch = 0;
  const result = await acquireAgentObservation({ read: async () => page(++epoch), targets: async () => [73], invalidate: vi.fn(),
    current: () => true, signature: value => value.text });
  expect(result).toMatchObject({ targets: [], window: { status: 'targets_unavailable', attempts: 3, target_count: 0, reason: 'context_changed' } });
  validateObservationWindow(result!.window, 0);
});
it('reacquires when a child document is replaced without changing the parent nonce, epoch or text', async () => {
  let reads = 0; let captures = 0;
  const result = await acquireAgentObservation({
    read: async () => ({ ...page(), documentGraph: (++reads === 1 ? 'b' : 'c').repeat(64) }),
    targets: async () => [++captures], invalidate: vi.fn(), current: () => true, signature: value => value.text
  });
  expect(result).toMatchObject({ targets: [2], window: { attempts: 2, document_graph_sha256: 'c'.repeat(64) } });
});
it('never represents a failed target transport as a consistent empty target collection', async () => {
  const targets = vi.fn(async (): Promise<number[]> => { throw new Error('CDP disconnected'); });
  const result = await acquireAgentObservation({ read: async () => page(), targets,
    invalidate: vi.fn(), current: () => true, signature: value => value.text });
  expect(result).toBeUndefined();
  expect(targets).toHaveBeenCalledTimes(3);
});
it('interrupts a stalled capture and fences late completion without accepting targets', async () => {
  let current = true; let release!: (targets: number[]) => void;
  const invalidate = vi.fn();
  const pending = acquireAgentObservation({ read: async () => page(), targets: () => new Promise<number[]>(resolve => { release=resolve; }),
    invalidate, current: () => current, signature: value => value.text });
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  current = false;
  expect(await pending).toBeUndefined();
  const invalidations = invalidate.mock.calls.length;
  release([73]); await Promise.resolve();
  expect(invalidate.mock.calls.length).toBe(invalidations);
});
it('bounds unavailable transport without exporting an old before-read as current', async () => {
  const invalidate = vi.fn();
  expect(await acquireAgentObservation({ read: async () => page(), targets: async () => new Promise<number[]>(() => {}),
    invalidate, current: () => true, signature: value => value.text, timeoutMs: 5 })).toBeUndefined();
  expect(invalidate.mock.calls.length).toBeGreaterThanOrEqual(3);
});
it.each(['count','authority','reason','document','attempts'])('rejects incompatible acquisition metadata: %s', mode => {
  const value: any = { schema_version:1, document_id:'a'.repeat(32), document_graph_sha256:'b'.repeat(64), capture_epoch:1, status:'consistent', reason:null, attempts:1, target_count:2 };
  if(mode==='count')value.target_count=1;
  if(mode==='authority')value.permission='allow';
  if(mode==='reason')value.reason='context_changed';
  if(mode==='document')value.document_id='foreign';
  if(mode==='attempts')value.attempts=4;
  expect(()=>validateObservationWindow(value,2)).toThrow('Invalid observation');
});

it('lets a finite viewport animation settle without accepting earlier coordinates', async () => {
  vi.useFakeTimers();
  try {
    const start = Date.now(); let captures = 0;
    const read = async () => {
      await new Promise(resolve => setTimeout(resolve, 5));
      return { ...page(), width: Math.max(560, 600 - Math.floor((Date.now() - start) / 5)) };
    };
    const result = acquireAgentObservation({ read, targets: async () => [++captures], invalidate: vi.fn(),
      current: () => true, signature: value => String(value.width) });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toMatchObject({ page: { width: 560 }, targets: [3], window: { status: 'consistent', attempts: 3 } });
  } finally { vi.useRealTimers(); }
});
it('cancels during layout settling before another target capture', async () => {
  vi.useFakeTimers();
  try {
    let current = true, reads = 0;
    const targets = vi.fn(async () => [73]);
    const result = acquireAgentObservation({ read: async () => page(++reads), targets, invalidate: vi.fn(),
      current: () => current, signature: value => value.text });
    await vi.advanceTimersByTimeAsync(50); current = false;
    await vi.advanceTimersByTimeAsync(25);
    expect(await result).toBeUndefined(); expect(targets).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});

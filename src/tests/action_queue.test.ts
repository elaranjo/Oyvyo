import { describe, expect, it, vi } from 'vitest';
import { ActionQueue, type ActionQueueSnapshot } from '../agents/action_queue';
import type { ActionCommand } from '../agents/action_agent';

const click: ActionCommand = { type: 'click', data: {} };
const move: ActionCommand = { type: 'move', data: { x: 10, y: 20 } };
const scroll: ActionCommand = { type: 'scroll', data: { amount: 50 } };

function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void } {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ActionQueue', () => {
  it('does not replay a potentially applied mutation even when retries are requested', async () => {
    let effects = 0;
    const runner = vi.fn(async () => { ++effects; throw new Error('Connection lost after dispatch'); });
    const queue = new ActionQueue(runner);
    await expect(queue.enqueue(click, { maxAttempts: 3 })).rejects.toThrow('Connection lost');
    expect(effects).toBe(1);
    expect(queue.snapshot().completed[0]).toMatchObject({ attempts: 1, maxAttempts: 1, status: 'failed' });
  });

  it.each([0, -1, NaN, Infinity, 4])('rejects invalid retry budget %s before execution', async maxAttempts => {
    const runner = vi.fn(async () => {});
    await expect(new ActionQueue(runner).enqueue({ type: 'checkCDP' }, { maxAttempts })).rejects.toThrow('Invalid queue attempt budget');
    expect(runner).not.toHaveBeenCalled();
  });

  it('executes enqueued tasks one at a time (serialized FIFO)', async () => {
    const calls: string[] = [];
    const first = deferred<void>();

    const runner = vi.fn((command: ActionCommand) => {
      calls.push(command.type);
      if (command.type === 'click') {
        return first.promise;
      }
      return Promise.resolve();
    });

    const queue = new ActionQueue(runner);

    const p1 = queue.enqueue(click);
    const p2 = queue.enqueue(move);

    // First task started; second must not have started yet.
    expect(calls).toEqual(['click']);
    first.resolve();
    await p1;
    await p2;

    expect(calls).toEqual(['click', 'move']);
  });

  it('retries a failing task up to maxAttempts before rejecting', async () => {
    let attempt = 0;
    const runner = vi.fn(async () => {
      attempt += 1;
      if (attempt < 3) {
        throw new Error('boom');
      }
    });

    const queue = new ActionQueue(runner);
    await expect(queue.enqueue({ type: 'checkCDP' }, { maxAttempts: 3 })).resolves.toBeUndefined();
    expect(runner).toHaveBeenCalledTimes(3);
  });

  it('rejects the task once maxAttempts is exhausted', async () => {
    const runner = vi.fn(async () => {
      throw new Error('always fails');
    });

    const queue = new ActionQueue(runner);
    await expect(queue.enqueue({ type: 'checkCDP' }, { maxAttempts: 2 })).rejects.toThrow('always fails');
    expect(runner).toHaveBeenCalledTimes(2);
  });

  it('records completed tasks in the history, limited to maxHistory', async () => {
    const runner = vi.fn(async () => undefined);

    const queue = new ActionQueue(runner, { maxHistory: 2 });

    await queue.enqueue(click);
    await queue.enqueue(move);
    await queue.enqueue(scroll);

    const snap = queue.snapshot();
    expect(snap.completed).toHaveLength(2);
    expect(snap.completed.map((t) => t.command.type)).toEqual(['move', 'scroll']);
  });

  it('notifies onSnapshot listeners with the queue state', async () => {
    const gate = deferred<void>();
    const runner = vi.fn((command: ActionCommand) => {
      if (command.type === 'click') {
        return gate.promise;
      }
      return Promise.resolve();
    });

    const queue = new ActionQueue(runner);
    const snapshots: ActionQueueSnapshot[] = [];
    queue.onSnapshot((s) => snapshots.push(s));

    const p1 = queue.enqueue(click);
    const p2 = queue.enqueue(move);

    // Latest processing snapshot reflects the running task and pending queue.
    const processing = [...snapshots].reverse().find((s) => s.isProcessing);
    expect(processing?.current?.command.type).toBe('click');
    expect(processing?.pending.map((t) => t.command.type)).toEqual(['move']);
    expect(processing?.current?.status).toBe('running');

    gate.resolve();
    await p1;
    await p2;

    const finalSnap = snapshots[snapshots.length - 1];
    expect(finalSnap.isProcessing).toBe(false);
    expect(finalSnap.completed.map((t) => t.command.type)).toEqual(['click', 'move']);
  });

  it('onSnapshot returns an unsubscribe function', async () => {
    const runner = vi.fn(async () => undefined);
    const queue = new ActionQueue(runner);

    const listener = vi.fn();
    const unsubscribe = queue.onSnapshot(listener);

    await queue.enqueue(click);
    expect(listener).toHaveBeenCalled();

    unsubscribe();
    listener.mockClear();
    await queue.enqueue(move);
    expect(listener).not.toHaveBeenCalled();
  });
});

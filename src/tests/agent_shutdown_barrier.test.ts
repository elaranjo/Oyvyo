import { describe, expect, it, vi } from 'vitest';
import { AgentShutdownBarrier } from '../main/agent_shutdown_barrier';

describe('agent shutdown drain', () => {
  it('cancels active work, waits for cleanup, and refuses new work through teardown', async () => {
    const barrier = new AgentShutdownBarrier(), order: string[] = [];
    const finish = barrier.track(() => { order.push('cancel'); })!;
    let completeTeardown!: () => void;
    const done = barrier.runAfterDrain(async () => {
      order.push('teardown');
      expect(barrier.track(() => {})).toBeUndefined();
      await new Promise<void>(resolve => { completeTeardown = resolve; });
    });
    expect(order).toEqual(['cancel']);
    expect(barrier.track(() => {})).toBeUndefined();
    finish(); finish();
    await vi.waitFor(() => expect(order).toEqual(['cancel', 'teardown']));
    expect(barrier.isDraining).toBe(true);
    completeTeardown(); await done;
    expect(barrier.isDraining).toBe(false);
  });

  it('refuses teardown at the deadline and permits retry after cleanup', async () => {
    vi.useFakeTimers();
    try {
      const barrier = new AgentShutdownBarrier(), teardown = vi.fn(async () => {});
      const cancel = vi.fn(), finish = barrier.track(cancel)!;
      const done = barrier.runAfterDrain(teardown, 50);
      const rejected = expect(done).rejects.toThrow('Agent shutdown drain timed out');
      await vi.advanceTimersByTimeAsync(50); await rejected;
      expect(teardown).not.toHaveBeenCalled(); expect(cancel).toHaveBeenCalledOnce();
      finish(); await barrier.runAfterDrain(teardown, 50);
      expect(teardown).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('drains other work even when cancellation throws and releases the gate after teardown failure', async () => {
    const barrier = new AgentShutdownBarrier();
    const finishFirst = barrier.track(() => { throw new Error('private callback detail'); })!;
    const finishSecond = barrier.track(() => { finishFirst(); finishSecond(); })!;
    await expect(barrier.runAfterDrain(async () => { throw new Error('storage unavailable'); })).rejects.toThrow('storage unavailable');
    expect(barrier.isDraining).toBe(false);
    const finish = barrier.track(() => {})!; finish();
    await expect(barrier.runAfterDrain(async () => 'ready')).resolves.toBe('ready');
  });
});

it('preserves only the owning protected task while cancelling ordinary work', async () => {
  const barrier = new AgentShutdownBarrier(), protectedCancel = vi.fn(), ordinaryCancel = vi.fn();
  const finishProtected = barrier.track(protectedCancel)!;
  const protection = finishProtected.protectTerminal(1000)!;
  let finishOrdinary!: () => void;
  finishOrdinary = barrier.track(() => { ordinaryCancel(); finishOrdinary(); })!;
  const teardown = vi.fn(async () => {}), draining = barrier.runAfterDrain(teardown, 50);
  expect(ordinaryCancel).toHaveBeenCalledOnce(); expect(protectedCancel).not.toHaveBeenCalled(); expect(protection.signal.aborted).toBe(false);
  expect(finishProtected.protectTerminal(30000)).toBeUndefined(); expect(barrier.track(() => {})).toBeUndefined(); expect(teardown).not.toHaveBeenCalled();
  finishProtected(); await draining;
  expect(teardown).toHaveBeenCalledOnce(); expect(protectedCancel).not.toHaveBeenCalled();
});

it('expires protection once and still requires cleanup before teardown', async () => {
  vi.useFakeTimers();
  try {
    const barrier = new AgentShutdownBarrier(), cancel = vi.fn(), finish = barrier.track(cancel)!;
    const protection = finish.protectTerminal(100)!;
    const teardown = vi.fn(async () => {}), draining = barrier.runAfterDrain(teardown, 50);
    await vi.advanceTimersByTimeAsync(99); expect(cancel).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1); expect(cancel).toHaveBeenCalledOnce(); expect(protection.signal.aborted).toBe(true); expect(teardown).not.toHaveBeenCalled();
    expect(finish.protectTerminal(100)).toBeUndefined(); finish(); await draining;
    expect(teardown).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

it('rejects teardown if an expired protected task never settles', async () => {
  vi.useFakeTimers();
  try {
    const barrier = new AgentShutdownBarrier(), cancel = vi.fn(), finish = barrier.track(cancel)!;
    finish.protectTerminal(100);
    const teardown = vi.fn(async () => {}), draining = barrier.runAfterDrain(teardown, 50);
    const rejected = expect(draining).rejects.toThrow('Agent shutdown drain timed out');
    await vi.advanceTimersByTimeAsync(151); await rejected;
    expect(cancel).toHaveBeenCalledOnce(); expect(teardown).not.toHaveBeenCalled(); finish(); expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

it('explicit interruption and release during drain revoke protection without granting another lease', async () => {
  const barrier = new AgentShutdownBarrier(), cancel = vi.fn(), finish = barrier.track(cancel)!;
  const protection = finish.protectTerminal(1000)!; finish.interrupt(); finish.interrupt();
  expect(cancel).toHaveBeenCalledOnce(); expect(protection.signal.aborted).toBe(true); expect(finish.protectTerminal(100)).toBeUndefined(); finish();
  const otherCancel = vi.fn(), other = barrier.track(otherCancel)!, protectedOther = other.protectTerminal(1000)!;
  const draining = barrier.runAfterDrain(async () => {}, 50); protectedOther.release();
  expect(otherCancel).toHaveBeenCalledOnce(); other(); await draining;
});

it('refuses invalid, concurrent and already settled protection', () => {
  const barrier = new AgentShutdownBarrier(), finish = barrier.track(() => {})!;
  for (const value of [0,-1,Infinity,NaN,30001]) expect(finish.protectTerminal(value)).toBeUndefined();
  const protection = finish.protectTerminal(1000)!; expect(finish.protectTerminal(1000)).toBeUndefined(); protection.release();
  expect(finish.protectTerminal(1000)).toBeDefined(); finish(); expect(finish.protectTerminal(1000)).toBeUndefined();
});

it('retires old protection handles without interrupting a newer task', async () => {
  const barrier = new AgentShutdownBarrier(), oldCancel = vi.fn(), nextCancel = vi.fn();
  const old = barrier.track(oldCancel)!, oldProtection = old.protectTerminal(1000)!;
  old();
  expect(oldProtection.signal.aborted).toBe(true);
  const next = barrier.track(nextCancel)!, nextProtection = next.protectTerminal(1000)!;
  old.interrupt(); oldProtection.release(); old();
  const draining = barrier.runAfterDrain(async () => {}, 50);
  expect(nextProtection.signal.aborted).toBe(false);
  expect(oldCancel).not.toHaveBeenCalled(); expect(nextCancel).not.toHaveBeenCalled();
  next(); await draining;
  expect(nextProtection.signal.aborted).toBe(true);
  expect(nextCancel).not.toHaveBeenCalled();
});


describe('scoped host task drain', () => {
  const one = {profileId:'profile',partition:'private:one'}, two = {profileId:'profile',partition:'private:two'};
  it('waits for exact partition cleanup and blocks readmission through teardown', async () => {
    const barrier=new AgentShutdownBarrier(), first=vi.fn(), other=vi.fn();
    const mutable={...one}, finish=barrier.track(first,mutable)!, finishOther=barrier.track(other,two)!;
    mutable.partition='private:changed';let release!:()=>void;
    const teardown=vi.fn(async()=>{expect(barrier.track(()=>{},one)).toBeUndefined();await new Promise<void>(resolve=>release=resolve);});
    const drained=barrier.runAfterScopeDrain(one,teardown);
    expect(first).toHaveBeenCalledOnce();expect(other).not.toHaveBeenCalled();expect(teardown).not.toHaveBeenCalled();
    expect(barrier.track(()=>{},one)).toBeUndefined();expect(barrier.isDraining).toBe(false);
    const unrelated=barrier.track(()=>{}, {profileId:'other',partition:'persist:other'});expect(unrelated).toBeDefined();unrelated!();
    finish();await vi.waitFor(()=>expect(teardown).toHaveBeenCalledOnce());release();await drained;finishOther();
    const next=barrier.track(()=>{},one);expect(next).toBeDefined();next!();
  });
  it('targets the closing window without cancelling another window in the same partition', async () => {
    const barrier=new AgentShutdownBarrier(),a=vi.fn(),b=vi.fn();
    const fa=barrier.track(a,{...one,windowId:'window-one'})!,fb=barrier.track(b,{...one,windowId:'window-two'})!;
    const done=barrier.runAfterScopeDrain({...one,windowId:'window-one'},async()=>{});
    expect(a).toHaveBeenCalledOnce();expect(b).not.toHaveBeenCalled();
    const other=barrier.track(()=>{},{...one,windowId:'window-two'});expect(other).toBeDefined();other!();fa();await done;fb();
  });
  it('drains all partitions of one profile while preserving another profile', async () => {
    const barrier=new AgentShutdownBarrier(), a=vi.fn(),b=vi.fn(),c=vi.fn();
    const fa=barrier.track(a,one)!,fb=barrier.track(b,{...two,partition:'persist:profile'})!,fc=barrier.track(c,{profileId:'other',partition:'private:other'})!;
    const done=barrier.runAfterScopeDrain({profileId:'profile'},async()=>{});
    expect(a).toHaveBeenCalledOnce();expect(b).toHaveBeenCalledOnce();expect(c).not.toHaveBeenCalled();fa();fb();await done;fc();
  });
  it('vetoes teardown on timeout and allows explicit retry after actual cleanup', async () => {
    vi.useFakeTimers();try{
      const barrier=new AgentShutdownBarrier(), finish=barrier.track(()=>{},one)!,teardown=vi.fn(async()=>{});
      const done=barrier.runAfterScopeDrain(one,teardown,50), assertion=expect(done).rejects.toThrow('Scoped agent drain timed out');
      await vi.advanceTimersByTimeAsync(50);await assertion;expect(teardown).not.toHaveBeenCalled();
      finish();await barrier.runAfterScopeDrain(one,teardown,50);expect(teardown).toHaveBeenCalledOnce();expect(vi.getTimerCount()).toBe(0);
    }finally{vi.useRealTimers();}
  });
  it('preserves only the already granted terminal protection', async () => {
    vi.useFakeTimers();try{
      const barrier=new AgentShutdownBarrier(),cancel=vi.fn(),finish=barrier.track(cancel,one)!,protection=finish.protectTerminal(100)!;
      const teardown=vi.fn(async()=>{}),done=barrier.runAfterScopeDrain(one,teardown,50);
      expect(finish.protectTerminal(100)).toBeUndefined();await vi.advanceTimersByTimeAsync(99);expect(cancel).not.toHaveBeenCalled();
      protection.release();expect(cancel).toHaveBeenCalledOnce();expect(teardown).not.toHaveBeenCalled();finish();await done;expect(teardown).toHaveBeenCalledOnce();expect(vi.getTimerCount()).toBe(0);
    }finally{vi.useRealTimers();}
  });
  it('holds global resource shutdown behind a previously admitted scoped cleanup ACK', async () => {
    const barrier=new AgentShutdownBarrier();let ack!:()=>void;const order:string[]=[];
    const scoped=barrier.runAfterScopeDrain(one,async()=>{order.push('native-release-start');await new Promise<void>(resolve=>ack=resolve);order.push('native-release-ack');});
    await vi.waitFor(()=>expect(order).toEqual(['native-release-start']));
    const global=barrier.runAfterDrain(async()=>{order.push('sidecar-stop');});
    await expect(barrier.runAfterScopeDrain(two,async()=>{})).rejects.toThrow('Global agent shutdown');
    expect(order).toEqual(['native-release-start']);ack();await scoped;await global;expect(order).toEqual(['native-release-start','native-release-ack','sidecar-stop']);
  });
  it('rejects overlapping or invalid scopes and releases the gate after failure', async () => {
    const barrier=new AgentShutdownBarrier();let release!:()=>void;
    const pending=barrier.runAfterScopeDrain(one,async()=>new Promise<void>(resolve=>release=resolve));
    await vi.waitFor(()=>expect(release).toBeDefined());
    await expect(barrier.runAfterScopeDrain({profileId:'profile'},async()=>{})).rejects.toThrow('already active');
    await expect(barrier.runAfterScopeDrain({profileId:'',partition:'private:one'},async()=>{})).rejects.toThrow('Invalid scoped');
    release();await pending;
    await expect(barrier.runAfterScopeDrain(one,async()=>{throw new Error('fixture teardown failure');})).rejects.toThrow('fixture teardown failure');
    const admitted=barrier.track(()=>{},one);expect(admitted).toBeDefined();admitted!();
  });
});

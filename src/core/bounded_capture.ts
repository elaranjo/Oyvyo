export interface CaptureLease {
  readonly signal: AbortSignal;
  assertCurrent(): void;
  onRetire(cleanup: () => Promise<unknown>): void;
}
/** A timed-out read may still own native resources. Admit no replacement until
 * the native operation and presentation cleanup actually settle. */
export class BoundedCapture {
  private pending = false;
  private settlement:Promise<void>=Promise.resolve();
  get isPending():boolean{return this.pending;}
  whenIdle():Promise<void>{return this.settlement;}
  async run<T>(operation: (lease: CaptureLease) => Promise<T>, signal?: AbortSignal, timeoutMs = 5000, deferDeadlineUntil?:Promise<unknown>): Promise<T | undefined> {
    if (this.pending || signal?.aborted || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) return undefined;
    this.pending = true;
    const controller = new AbortController();
    const cleanups: Array<() => Promise<unknown>> = [];
    const receipts: Promise<unknown>[] = [];
    let retired = false;
    let cleanupStarted = false;
    let resolveRetired!: () => void;
    const retirement = new Promise<undefined>(resolve => { resolveRetired = () => resolve(undefined); });
    const cleanup = (callback: () => Promise<unknown>) => { receipts.push(Promise.resolve().then(callback).catch(() => undefined)); };
    const startCleanup = () => {
      if (cleanupStarted) return;
      cleanupStarted = true; controller.abort();
      for (const callback of cleanups) cleanup(callback);
    };
    const retire = () => {
      if (retired) return;
      retired = true; startCleanup(); resolveRetired();
    };
    signal?.addEventListener('abort', retire, { once: true });
    let timer:ReturnType<typeof setTimeout>|undefined;
    let deadline: number | undefined;
    const startDeadline=()=>{
      if(!retired&&!cleanupStarted&&!timer){
        deadline = performance.now() + timeoutMs;
        timer=setTimeout(retire,timeoutMs);
      }
    };
    if(deferDeadlineUntil)void deferDeadlineUntil.then(startDeadline,retire);else startDeadline();
    // Timers can be delayed by synchronous native preparation or event-loop
    // load. The clock also guards admission, native boundaries and publication.
    const retireIfExpired = () => {
      if (deadline !== undefined && performance.now() >= deadline) retire();
    };
    const lease: CaptureLease = {
      signal: controller.signal,
      assertCurrent: () => {
        retireIfExpired();
        if (retired || cleanupStarted || signal?.aborted) throw new Error('Capture retired');
      },
      onRetire: callback => { if (cleanupStarted) cleanup(callback); else cleanups.push(callback); },
    };
    const work = Promise.resolve().then(() => { lease.assertCurrent(); return operation(lease); }).catch(() => undefined);
    // Observe both late values and errors; neither can escape the public race.
    const settled = work.then(async value => {
      startCleanup();
      // A cleanup can discover another owned resource while it is running.
      // Drain all receipts registered by the current batch before admitting a
      // replacement, rather than snapshotting the initial array once.
      let completed = 0;
      while (completed < receipts.length) {
        const end = receipts.length;
        await Promise.allSettled(receipts.slice(completed, end));
        completed = end;
      }
      retireIfExpired();
      this.pending = false;
      return !retired && !signal?.aborted ? value : undefined;
    });
    this.settlement=settled.then(()=>undefined);
    try { return await Promise.race([settled, retirement]); }
    finally { if(timer)clearTimeout(timer); signal?.removeEventListener('abort', retire); }
  }
}

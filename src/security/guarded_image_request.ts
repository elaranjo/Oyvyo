/** Revalidate an image's authorization and provenance before egress and while
 * awaiting inference. Aborting cannot retract bytes already transmitted. */
export async function guardedImageRequest<T>(options: {
  signal: AbortSignal;
  isCurrent: () => Promise<boolean>;
  request: (signal: AbortSignal) => Promise<T>;
  timeoutMs: number;
}): Promise<T> {
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > 2_147_483_647) {
    throw new DOMException('Image assessment time budget unavailable', 'AbortError');
  }
  const deadlineAt = performance.now() + options.timeoutMs;
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal.addEventListener('abort', abort, { once: true });
  if (options.signal.aborted) abort();
  const deadline = setTimeout(abort, Math.max(0, deadlineAt - performance.now()));
  let polling = false;
  const readTimers = new Set<ReturnType<typeof setTimeout>>();
  const checkDeadline = () => {
    if (performance.now() >= deadlineAt) abort();
  };
  const check = async () => {
    checkDeadline();
    if (controller.signal.aborted) throw new DOMException('Image assessment invalidated', 'AbortError');
    const readDeadlineAt = Math.min(deadlineAt, performance.now() + 1000);
    const timer = setTimeout(abort, Math.max(0, readDeadlineAt - performance.now()));
    readTimers.add(timer);
    let current: boolean;
    try { current = await options.isCurrent(); }
    finally { clearTimeout(timer); readTimers.delete(timer); }
    if (performance.now() >= readDeadlineAt) abort();
    if (!current) {
      abort();
      throw new DOMException('Image assessment provenance changed', 'AbortError');
    }
    checkDeadline();
    if (controller.signal.aborted) throw new DOMException('Image assessment invalidated', 'AbortError');
  };
  let rejectAbort: (() => void) | undefined;
  const interrupted = new Promise<never>((_, reject) => {
    rejectAbort = () => reject(new DOMException('Image assessment invalidated', 'AbortError'));
    controller.signal.addEventListener('abort', rejectAbort, { once: true });
  });
  // Attach a handler even if initial validation fails before the request starts.
  void interrupted.catch(() => {});
  const watch = setInterval(() => {
    if (polling || controller.signal.aborted) return;
    polling = true;
    void check().catch(abort).finally(() => { polling = false; });
  }, 50);
  try {
    await Promise.race([check(), interrupted]);
    // The owner can revoke after the admission promise wins the race but
    // before this continuation runs. Do not invoke a transport in that gap.
    checkDeadline();
    if (controller.signal.aborted) throw new DOMException('Image assessment invalidated', 'AbortError');
    const value = await Promise.race([options.request(controller.signal), interrupted]);
    await Promise.race([check(), interrupted]);
    // Revocation or the monotonic deadline may win after the final check's
    // promise settles but before this continuation can publish its value.
    checkDeadline();
    if (controller.signal.aborted) throw new DOMException('Image assessment invalidated', 'AbortError');
    return value;
  } finally {
    clearInterval(watch);
    clearTimeout(deadline);
    for (const timer of readTimers) clearTimeout(timer);
    readTimers.clear();
    options.signal.removeEventListener('abort', abort);
    if (rejectAbort) controller.signal.removeEventListener('abort', rejectAbort);
    controller.abort();
  }
}

/** Revalidate an image's authorization and provenance before egress and while
 * awaiting inference. Aborting cannot retract bytes already transmitted. */
export async function guardedImageRequest<T>(options: {
  signal: AbortSignal;
  isCurrent: () => Promise<boolean>;
  request: (signal: AbortSignal) => Promise<T>;
  timeoutMs: number;
}): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal.addEventListener('abort', abort, { once: true });
  if (options.signal.aborted) abort();
  const deadline = setTimeout(abort, options.timeoutMs);
  let polling = false;
  const check = async () => {
    if (controller.signal.aborted) throw new DOMException('Image assessment invalidated', 'AbortError');
    if (!await options.isCurrent()) {
      abort();
      throw new DOMException('Image assessment provenance changed', 'AbortError');
    }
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
    const value = await Promise.race([options.request(controller.signal), interrupted]);
    await Promise.race([check(), interrupted]);
    return value;
  } finally {
    clearInterval(watch);
    clearTimeout(deadline);
    options.signal.removeEventListener('abort', abort);
    if (rejectAbort) controller.signal.removeEventListener('abort', rejectAbort);
    controller.abort();
  }
}

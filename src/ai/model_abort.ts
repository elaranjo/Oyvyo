/** Closed error metadata; caller-supplied abort reasons never become diagnostics. */
export function modelAbortError(signal?: AbortSignal): DOMException {
  const deadline = signal?.aborted && signal.reason?.name === 'TimeoutError';
  return new DOMException(deadline ? 'Model request deadline exceeded' : 'Model request cancelled', deadline ? 'TimeoutError' : 'AbortError');
}

/** Only for read-only preparation work. Abandoning this wait does not cancel
 * native work and must never be used to settle a dispatched load/inference. */
export function awaitModelPreparation<T>(pending: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return pending;
  return new Promise<T>((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(modelAbortError(signal)); };
    signal.addEventListener('abort', abort, { once: true });
    void pending.then(value => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) reject(modelAbortError(signal)); else resolve(value);
    }, error => {
      signal.removeEventListener('abort', abort);
      reject(signal.aborted ? modelAbortError(signal) : error);
    });
    if (signal.aborted) abort();
  });
}

export function modelPreparationDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(modelAbortError(signal));
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(modelAbortError(signal)); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** A stale assessment cannot publish a result or start a fallback. Await the
 * request's own cancellation/settlement rather than abandoning its SDK receipt. */
export class AgentAssessmentInvalidatedError extends Error {
  constructor() { super('Assessment context changed; reobserve before accepting evidence'); this.name = 'AgentAssessmentInvalidatedError'; }
}
export async function withCurrentAgentAssessment<T>(options: {
  signal: AbortSignal;
  isCurrent: () => boolean;
  request: (signal: AbortSignal, assertCurrent: () => void) => Promise<T>;
}): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const check = () => {
    try { if (options.signal.aborted || !options.isCurrent()) abort(); }
    catch { abort(); }
  };
  const assertCurrent = () => { check(); if (controller.signal.aborted) throw new AgentAssessmentInvalidatedError(); };
  options.signal.addEventListener('abort', abort, { once: true });
  check();
  const watch = setInterval(check, 50);
  try {
    if (controller.signal.aborted) throw new AgentAssessmentInvalidatedError();
    const value = await options.request(controller.signal, assertCurrent);
    check();
    if (controller.signal.aborted) throw new AgentAssessmentInvalidatedError();
    return value;
  } catch (error) {
    check();
    if (controller.signal.aborted) throw new AgentAssessmentInvalidatedError();
    throw error;
  } finally {
    clearInterval(watch);
    options.signal.removeEventListener('abort', abort);
    controller.abort();
  }
}

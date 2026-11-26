import { isAssessmentInvalidationReason, isAssessmentInvalidationStage,
  type AssessmentInvalidationReason, type AssessmentInvalidationStage } from '../security/assessment_invalidation';
/** A stale assessment cannot publish a result or start a fallback. Await the
 * request's own cancellation/settlement rather than abandoning its SDK receipt. */
export class AgentAssessmentInvalidatedError extends Error {
  readonly reason: AssessmentInvalidationReason;
  readonly stage: AssessmentInvalidationStage;
  constructor(reason: AssessmentInvalidationReason = 'assessment_context_changed', stage: AssessmentInvalidationStage = 'assessment_during_request') {
    super('Assessment context changed; reobserve before accepting evidence'); this.name = 'AgentAssessmentInvalidatedError';
    this.reason = isAssessmentInvalidationReason(reason) ? reason : 'assessment_context_changed';
    this.stage = isAssessmentInvalidationStage(stage) ? stage : 'assessment_during_request';
  }
}
export async function withCurrentAgentAssessment<T>(options: {
  signal: AbortSignal;
  isCurrent: () => boolean | AssessmentInvalidationReason;
  request: (signal: AbortSignal, assertCurrent: () => void) => Promise<T>;
}): Promise<T> {
  const controller = new AbortController();
  let phase: AssessmentInvalidationStage = 'assessment_before_request';
  let first: { reason: AssessmentInvalidationReason; stage: AssessmentInvalidationStage } | undefined;
  const invalidate = (reason: AssessmentInvalidationReason, stage: AssessmentInvalidationStage) => {
    first ??= { reason, stage }; controller.abort();
  };
  const abort = () => invalidate('assessment_parent_aborted', phase);
  const check = (stage: AssessmentInvalidationStage) => {
    if (first) return;
    if (options.signal.aborted) { invalidate('assessment_parent_aborted', stage); return; }
    try {
      const value = options.isCurrent();
      if (value !== true) invalidate(isAssessmentInvalidationReason(value) ? value : 'assessment_context_changed', stage);
    } catch { invalidate('assessment_check_failed', stage); }
  };
  const stale = () => new AgentAssessmentInvalidatedError(first?.reason, first?.stage);
  const assertCurrent = () => { check('assessment_before_dispatch'); if (controller.signal.aborted) throw stale(); };
  options.signal.addEventListener('abort', abort, { once: true });
  check('assessment_before_request');
  const watch = setInterval(() => check('assessment_during_request'), 50);
  try {
    if (controller.signal.aborted) throw stale();
    phase = 'assessment_during_request';
    const value = await options.request(controller.signal, assertCurrent);
    phase = 'assessment_after_response'; check(phase);
    if (controller.signal.aborted) throw stale();
    return value;
  } catch (error) {
    check(phase);
    if (controller.signal.aborted) throw stale();
    throw error;
  } finally {
    clearInterval(watch);
    options.signal.removeEventListener('abort', abort);
    controller.abort();
  }
}

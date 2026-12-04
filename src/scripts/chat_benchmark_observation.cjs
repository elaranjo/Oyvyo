// Evaluated in the renderer as well as tested independently. Times share the
// renderer's monotonic clock; null means the corresponding event was unseen.
function beginChatMeasurement(measurement, now) {
  if (!measurement || measurement.start !== null || !Number.isFinite(now) || now < 0) return false;
  measurement.start = now;
  return true;
}

function chatBenchmarkObservation(measurement, now, visibleOutcome) {
  if (!measurement || !Number.isFinite(measurement.start) || !Number.isFinite(now) || now < measurement.start) return null;
  const elapsed = value => Number.isFinite(value) && value >= measurement.start && value <= now ? value - measurement.start : null;
  return {
    observedAfterMs: now - measurement.start,
    userEchoMs: elapsed(measurement.userEcho),
    assistantFeedbackMs: elapsed(measurement.assistantFeedback),
    firstAssistantTextMs: elapsed(measurement.firstAssistantText),
    firstAnswerTextMs: elapsed(measurement.firstAnswerText),
    firstAnswerRenderFrameMs: elapsed(measurement.firstAnswerRenderFrame),
    deliveryPendingMs: elapsed(measurement.deliveryPending),
    terminalMs: elapsed(measurement.terminal),
    observedOutcome: typeof visibleOutcome === 'string' ? visibleOutcome : null,
    terminalOutcome: elapsed(measurement.terminal) === null ? null : measurement.outcome,
  };
}

// Progress can publish a provisional suspended label before final chat text.
// Only an idle, trusted status and a new rendered terminal message qualify.
function settledChatDelivery(status, newAssistant, outcome, busyControlVisible) {
  return Boolean(status && status.busy === false && !status.error && newAssistant && !busyControlVisible &&
    ['completed', 'failed', 'suspended', 'cancelled', 'awaiting_clarification', 'awaiting_user'].includes(outcome));
}

function validPostTaskReleaseBoundary(measurement) {
  return Boolean(measurement && Number.isFinite(measurement.terminalMs) && measurement.terminalMs >= 0 &&
    measurement.rendererBusy === false && measurement.rendererHasError === false && measurement.cancelControlVisible === false &&
    ['completed', 'failed', 'suspended', 'cancelled', 'awaiting_clarification', 'awaiting_user'].includes(measurement.outcome));
}

function assistantBodyText(renderedMessageText, outcomeBadgeText) {
  if (typeof renderedMessageText !== 'string') return '';
  const rendered = renderedMessageText.trim();
  const badge = typeof outcomeBadgeText === 'string' ? outcomeBadgeText.trim() : '';
  return (badge && rendered.startsWith(badge) ? rendered.slice(badge.length) : rendered).trim();
}

function renderedFrameCandidate(candidate) {
  const rect = candidate?.rect, viewport = candidate?.viewport;
  const clipRect = candidate?.clipRect;
  const intersectsViewport = rect && viewport && rect.right > 0 && rect.bottom > 0 &&
    rect.left < viewport.width && rect.top < viewport.height;
  const intersectsClip = !clipRect || (rect && rect.right > clipRect.left && rect.bottom > clipRect.top &&
    rect.left < clipRect.right && rect.top < clipRect.bottom);
  return Boolean(candidate?.connected && candidate?.documentVisible && candidate.display !== 'none' &&
    candidate.visibility !== 'hidden' && candidate.visibility !== 'collapse' &&
    Number.isFinite(Number(candidate.opacity)) && Number(candidate.opacity) > 0 &&
    rect && viewport && Number.isFinite(rect.width) && Number.isFinite(rect.height) && rect.width > 0 && rect.height > 0 &&
    intersectsViewport && intersectsClip);
}

function renderOpportunityEvidence(measurement) {
  if (!Number.isFinite(measurement?.firstAnswerTextMs)) return { eligible: false, reason: 'answer_dom_not_observed' };
  if (Number.isFinite(measurement?.firstAnswerRenderFrameMs)) {
    return measurement.firstAnswerRenderFrameMs >= measurement.firstAnswerTextMs
      ? { eligible: true, reason: 'observed' }
      : { eligible: false, reason: 'render_opportunity_precedes_answer' };
  }
  return { eligible: false, reason: measurement?.firstAnswerRenderFrameCheck?.documentVisible === false
    ? 'document_hidden' : 'render_opportunity_not_observed' };
}

function assistantAnswerText(renderedMessageText, outcomeBadgeText, outcome) {
  if (!['completed', 'delivery_pending'].includes(outcome)) return '';
  if (typeof renderedMessageText !== 'string') return '';
  const rendered = renderedMessageText.trim();
  const badge = typeof outcomeBadgeText === 'string' ? outcomeBadgeText.trim() : '';
  return (badge && rendered.startsWith(badge) ? rendered.slice(badge.length) : rendered).trim();
}

function syntheticIntentAssessment(objective, scenario, schema) {
  const result = { schema_version: 1, objective, deliveries: [scenario === 'page-read' ? 'read_current_page' : 'conversation'],
    required_context: scenario === 'page-read' ? ['current_page'] : [], clarification: null };
  const properties = schema?.properties || {};
  if ('first_search' in properties) result.first_search = null;
  if ('reading_scope' in properties) result.reading_scope = scenario === 'page-read' ? 'selected_information' : 'none';
  if ('reading_source_ids' in properties) result.reading_source_ids = [];
  if ('opening_source_id' in properties) result.opening_source_id = null;
  if ('continues_pending_request' in properties) result.continues_pending_request = false;
  return result;
}
module.exports = { beginChatMeasurement, chatBenchmarkObservation, settledChatDelivery, validPostTaskReleaseBoundary, assistantBodyText, assistantAnswerText, renderedFrameCandidate, renderOpportunityEvidence, syntheticIntentAssessment };

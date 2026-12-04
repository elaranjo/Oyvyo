'use strict';

const captureKey = row => `${row.phase}/${row.generation}/${row.captureSequence}/${row.captureId}`;
const allowedStages = new Set(['primary_assessment', 'independent_visual_reading', 'independent_completion_review']);

function assertRealVisualRun(report) {
  if (report?.status !== 'passed' || report.syntheticImageConsent !== true || report.realProviderCheck?.provider !== 'openai' ||
      report.realProviderCheck?.model !== 'gpt-5-mini' || report.realProviderCheck?.endpointClass !== 'fixed_remote' ||
      report.realProviderCheck?.processing !== 'remote' || report.realProviderCheck?.syntheticPageOnly !== true ||
      report.realProviderCheck?.outcome !== 'completed' || report.realProviderCheck?.expectedColorMentioned !== true ||
      report.realProviderChat?.outcome !== 'completed' || report.realProviderChat?.answerPresent !== true) {
    throw new Error('real_visual_delivery_unverified');
  }
  const captures = report.visualFrameCaptures?.events;
  const assessments = report.visualProviderAssessments?.events;
  const transports = report.sidecarRequestMetrics?.transport;
  if (!Array.isArray(captures) || !Array.isArray(assessments) || !Array.isArray(transports)) throw new Error('real_visual_diagnostics_missing');
  const providerFrames = captures.filter(row => row.captureRole === 'provider_evidence' && row.outcome === 'captured' &&
    Number.isSafeInteger(row.generation) && Number.isSafeInteger(row.captureSequence) && typeof row.captureId === 'string');
  const resolved = assessments.filter(row => row.outcome === 'resolved' && allowedStages.has(row.requestStage));
  const matched = resolved.filter(row => providerFrames.some(frame => captureKey(frame) === captureKey(row)));
  if (matched.length === 0) throw new Error('real_visual_assessment_not_bound_to_capture');
  const successfulWireStages = new Set(matched.filter(row => allowedStages.has(row.requestStage)).map(row => row.requestStage));
  const matchedCaptureIds = new Set(matched.map(row => row.captureId));
  const wire = transports.filter(row => successfulWireStages.has(row.visualRequestStage) && matchedCaptureIds.has(row.visualCaptureId) && row.outcome === 'ok' &&
    row.visualCapturePresent === true && row.visualPayloadMatchesFrame === true && Number.isSafeInteger(row.imageCount) && row.imageCount > 0);
  if (wire.length === 0) throw new Error('real_visual_frame_not_in_successful_provider_request');
  const mismatched = transports.some(row => successfulWireStages.has(row.visualRequestStage) &&
    matchedCaptureIds.has(row.visualCaptureId) && row.visualPayloadMatchesFrame === false);
  if (mismatched) throw new Error('real_visual_frame_payload_mismatch');
  return { passed: true, provider: 'openai', model: 'gpt-5-mini', endpointClass: report.realProviderCheck.endpointClass,
    screenshotCaptures: report.sidecarRequestMetrics.screenshots?.length ?? null,
    captureBoundAssessments: matched.length, successfulFramePayloadRequests: wire.length,
    scope: 'Synthetic canvas only. The exact selected frame bytes were present in the successful outbound request body; this does not attest provider-side processing.' };
}

function assertRealVisualConflictRun(report) {
  if (report?.status !== 'passed' || report.syntheticImageConsent !== true || report.realProviderCheck?.provider !== 'openai' ||
      report.realProviderCheck?.model !== 'gpt-5-mini' || report.realProviderCheck?.endpointClass !== 'fixed_remote' ||
      report.realProviderCheck?.processing !== 'remote' || report.realProviderCheck?.syntheticPageOnly !== true ||
      report.realProviderCheck?.fixturePageVisible !== true || report.realProviderCheck?.conflictRecognized !== true ||
      report.realProviderChat?.answerPresent !== true ||
      report.realProviderCheck?.browserActionCount !== 0 || !['completed', 'awaiting_clarification', 'suspended'].includes(report.realProviderCheck?.outcome) ||
      report.realProviderChat?.answerPresent !== true) {
    throw new Error('real_visual_conflict_delivery_unverified');
  }
  const captures = report.visualFrameCaptures?.events;
  const assessments = report.visualProviderAssessments?.events;
  const transports = report.sidecarRequestMetrics?.transport;
  if (!Array.isArray(captures) || !Array.isArray(assessments) || !Array.isArray(transports)) throw new Error('real_visual_diagnostics_missing');
  const providerFrames = captures.filter(row => row.captureRole === 'provider_evidence' && row.outcome === 'captured' &&
    Number.isSafeInteger(row.generation) && Number.isSafeInteger(row.captureSequence) && typeof row.captureId === 'string');
  const resolved = assessments.filter(row => row.outcome === 'resolved' && allowedStages.has(row.requestStage));
  const matched = resolved.filter(row => providerFrames.some(frame => captureKey(frame) === captureKey(row)));
  if (matched.length === 0) throw new Error('real_visual_assessment_not_bound_to_capture');
  const stages = new Set(matched.map(row => row.requestStage));
  const ids = new Set(matched.map(row => row.captureId));
  const wire = transports.filter(row => stages.has(row.visualRequestStage) && ids.has(row.visualCaptureId) && row.outcome === 'ok' &&
    row.visualCapturePresent === true && row.visualPayloadMatchesFrame === true && Number.isSafeInteger(row.imageCount) && row.imageCount > 0);
  if (wire.length === 0) throw new Error('real_visual_frame_not_in_successful_provider_request');
  if (transports.some(row => stages.has(row.visualRequestStage) && ids.has(row.visualCaptureId) && row.visualPayloadMatchesFrame === false)) {
    throw new Error('real_visual_frame_payload_mismatch');
  }
  return { passed: true, provider: 'openai', model: 'gpt-5-mini', endpointClass: report.realProviderCheck.endpointClass,
    conflictRecognized: true, browserActionCount: 0, captureBoundAssessments: matched.length,
    successfulFramePayloadRequests: wire.length,
    scope: 'Synthetic contradictory text and canvas only. The exact selected frame bytes were present in the successful outbound request; this does not attest provider-side processing.' };
}

function assertRealVisualTransitionRun(report) {
  if (report?.status !== 'passed' || report.syntheticImageConsent !== true || report.realProviderCheck?.provider !== 'openai' ||
      report.realProviderCheck?.model !== 'gpt-5-mini' || report.realProviderCheck?.endpointClass !== 'fixed_remote' ||
      report.realProviderCheck?.processing !== 'remote' || report.realProviderCheck?.syntheticPageOnly !== true ||
      report.realProviderCheck?.outcome !== 'completed' || report.realProviderCheck?.expectedColorMentioned !== true ||
      report.realProviderChat?.outcome !== 'completed' || report.realProviderChat?.answerPresent !== true ||
      report.syntheticDocumentChange?.screenshotEventsAtDetection < 1 ||
      typeof report.syntheticDocumentChange?.loadedAtTimestamp !== 'string' ||
      !Number.isFinite(Date.parse(report.syntheticDocumentChange.loadedAtTimestamp)) ||
      !report.realProviderCheck?.formPhaseTraceAvailable) {
    throw new Error('real_visual_transition_delivery_unverified');
  }
  const actions = report.formPhaseTrace;
  if (!Array.isArray(actions) || report.realProviderCheck.browserActionCount !== 0) throw new Error('real_visual_transition_action_observed');
  const loadedAt = Date.parse(report.syntheticDocumentChange.loadedAtTimestamp);
  const captures = report.visualFrameCaptures?.events;
  const assessments = report.visualProviderAssessments?.events;
  const transports = report.sidecarRequestMetrics?.transport;
  if (!Array.isArray(captures) || !Array.isArray(assessments) || !Array.isArray(transports)) throw new Error('real_visual_diagnostics_missing');
  const currentFrames = captures.filter(row => row.captureRole === 'provider_evidence' && row.outcome === 'captured' &&
    typeof row.timestamp === 'string' && Date.parse(row.timestamp) >= loadedAt &&
    Number.isSafeInteger(row.generation) && Number.isSafeInteger(row.captureSequence) && typeof row.captureId === 'string');
  const resolved = assessments.filter(row => row.outcome === 'resolved' && allowedStages.has(row.requestStage));
  const matched = resolved.filter(row => currentFrames.some(frame => captureKey(frame) === captureKey(row)));
  if (matched.length === 0) throw new Error('real_visual_transition_capture_not_current');
  const stages = new Set(matched.map(row => row.requestStage));
  const ids = new Set(matched.map(row => row.captureId));
  const wire = transports.filter(row => stages.has(row.visualRequestStage) && ids.has(row.visualCaptureId) && row.outcome === 'ok' &&
    row.visualCapturePresent === true && row.visualPayloadMatchesFrame === true && Number.isSafeInteger(row.imageCount) && row.imageCount > 0);
  if (wire.length === 0) throw new Error('real_visual_transition_frame_not_delivered');
  if (transports.some(row => stages.has(row.visualRequestStage) && ids.has(row.visualCaptureId) && row.visualPayloadMatchesFrame === false)) {
    throw new Error('real_visual_frame_payload_mismatch');
  }
  return { passed: true, provider: 'openai', model: 'gpt-5-mini', endpointClass: report.realProviderCheck.endpointClass,
    currentDocumentCaptureBoundAssessments: matched.length, successfulFramePayloadRequests: wire.length,
    scope: 'Synthetic document transition only. A provider assessment was bound to a frame captured after the updated page load and the exact frame bytes occurred in a successful outbound request; this does not attest provider-side processing.' };
}

module.exports = { assertRealVisualRun, assertRealVisualConflictRun, assertRealVisualTransitionRun };

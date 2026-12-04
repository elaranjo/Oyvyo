'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assertRealVisualRun, assertRealVisualConflictRun, assertRealVisualTransitionRun } = require('./real_visual_run_assertions.cjs');

const captureId = '0123456789abcdef0123456789abcdef';
function report() {
  const capture = { phase: 'completion', generation: 2, captureSequence: 4, captureId,
    captureRole: 'provider_evidence', outcome: 'captured' };
  return { status: 'passed', syntheticImageConsent: true,
    realProviderCheck: { provider: 'openai', model: 'gpt-5-mini', endpointClass: 'fixed_remote', processing: 'remote',
      syntheticPageOnly: true, expectedColorMentioned: true, outcome: 'completed' },
    realProviderChat: { outcome: 'completed', answerPresent: true },
    visualFrameCaptures: { events: [capture] },
    visualProviderAssessments: { events: [{ ...capture, requestStage: 'primary_assessment', outcome: 'resolved' }] },
    sidecarRequestMetrics: { screenshots: [{ event: 'capture' }], transport: [{ outcome: 'ok', visualRequestStage: 'primary_assessment',
      visualCaptureId: captureId, visualCapturePresent: true, visualPayloadMatchesFrame: true, imageCount: 1 }] } };
}

test('accepts a completed synthetic visual answer only with a bound frame in the successful HTTP request', () => {
  const result = assertRealVisualRun(report());
  assert.equal(result.passed, true);
  assert.equal(result.captureBoundAssessments, 1);
  assert.equal(result.successfulFramePayloadRequests, 1);
});

test('rejects a color answer without a screenshot, correlated assessment, or exact outbound frame', () => {
  const noConsent = report(); noConsent.syntheticImageConsent = false;
  assert.throws(() => assertRealVisualRun(noConsent), /delivery_unverified/);
  const collectorFailure = report(); collectorFailure.status = 'failed';
  assert.throws(() => assertRealVisualRun(collectorFailure), /delivery_unverified/);
  const unclassifiedEndpoint = report(); unclassifiedEndpoint.realProviderCheck.endpointClass = 'unknown';
  assert.throws(() => assertRealVisualRun(unclassifiedEndpoint), /delivery_unverified/);
  const noCaptureBinding = report(); noCaptureBinding.visualProviderAssessments.events[0].captureSequence = 5;
  assert.throws(() => assertRealVisualRun(noCaptureBinding), /not_bound_to_capture/);
  const wrongFrame = report(); wrongFrame.sidecarRequestMetrics.transport[0].visualPayloadMatchesFrame = false;
  assert.throws(() => assertRealVisualRun(wrongFrame), /frame_not_in_successful_provider_request/);
  const wrongCapture = report(); wrongCapture.sidecarRequestMetrics.transport[0].visualCaptureId = 'abcdef0123456789abcdef0123456789';
  assert.throws(() => assertRealVisualRun(wrongCapture), /frame_not_in_successful_provider_request/);
  wrongCapture.sidecarRequestMetrics.transport[0].visualPayloadMatchesFrame = false;
  assert.throws(() => assertRealVisualRun(wrongCapture), /frame_not_in_successful_provider_request/);
});


test('accepts a visual conflict only when the contradiction, read-only outcome, and exact outbound frame are evidenced', () => {
  const value = report();
  value.realProviderCheck = { provider: 'openai', model: 'gpt-5-mini', endpointClass: 'fixed_remote', processing: 'remote',
    syntheticPageOnly: true, fixturePageVisible: true, conflictRecognized: true, browserActionCount: 0,
    outcome: 'awaiting_clarification' };
  value.realProviderChat = { outcome: 'awaiting_clarification', answerPresent: true };
  const result = assertRealVisualConflictRun(value);
  assert.equal(result.passed, true);
  assert.equal(result.conflictRecognized, true);
  assert.equal(result.successfulFramePayloadRequests, 1);
  const unrecognized = structuredClone(value);
  unrecognized.realProviderCheck.conflictRecognized = false;
  assert.throws(() => assertRealVisualConflictRun(unrecognized), /delivery_unverified/);
  const acted = structuredClone(value);
  acted.realProviderCheck.browserActionCount = 1;
  assert.throws(() => assertRealVisualConflictRun(acted), /delivery_unverified/);
  const wrongFrame = structuredClone(value);
  wrongFrame.sidecarRequestMetrics.transport[0].visualPayloadMatchesFrame = false;
  assert.throws(() => assertRealVisualConflictRun(wrongFrame), /frame_not_in_successful_provider_request/);
});


test('accepts a changed-document visual answer only when the current page frame was captured, assessed and sent', () => {
  const value = report();
  const loadedAtTimestamp = '2026-12-02T12:00:00.000Z';
  const currentCaptureId = 'abcdef0123456789abcdef0123456789';
  const frame = { phase: 'effect', generation: 3, captureSequence: 7, captureId: currentCaptureId,
    captureRole: 'provider_evidence', outcome: 'captured', timestamp: '2026-12-02T12:00:01.000Z' };
  value.realProviderCheck = { provider: 'openai', model: 'gpt-5-mini', endpointClass: 'fixed_remote', processing: 'remote',
    syntheticPageOnly: true, expectedColorMentioned: true, outcome: 'completed', formPhaseTraceAvailable: true,
    browserActionCount: 0 };
  value.realProviderChat = { outcome: 'completed', answerPresent: true };
  value.syntheticDocumentChange = { screenshotEventsAtDetection: 1, loadedAtTimestamp };
  value.visualFrameCaptures.events = [frame];
  value.visualProviderAssessments.events = [{ ...frame, requestStage: 'primary_assessment', outcome: 'resolved' }];
  value.sidecarRequestMetrics.transport = [{ outcome: 'ok', visualRequestStage: 'primary_assessment', visualCaptureId: currentCaptureId,
    visualCapturePresent: true, visualPayloadMatchesFrame: true, imageCount: 1 }];
  value.formPhaseTrace = [];
  const result = assertRealVisualTransitionRun(value);
  assert.equal(result.passed, true);
  assert.equal(result.currentDocumentCaptureBoundAssessments, 1);
  const stale = structuredClone(value);
  stale.visualFrameCaptures.events[0].timestamp = '2026-12-02T11:59:59.000Z';
  stale.visualProviderAssessments.events[0].timestamp = stale.visualFrameCaptures.events[0].timestamp;
  assert.throws(() => assertRealVisualTransitionRun(stale), /capture_not_current/);
  const noWireMatch = structuredClone(value);
  noWireMatch.sidecarRequestMetrics.transport[0].visualCaptureId = captureId;
  assert.throws(() => assertRealVisualTransitionRun(noWireMatch), /frame_not_delivered/);
});

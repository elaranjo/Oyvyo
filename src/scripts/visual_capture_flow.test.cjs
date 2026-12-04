'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeVisualCaptureFlow } = require('./visual_capture_flow.cjs');

const captureId = '0123456789abcdef0123456789abcdef';
const capture = (captureRole, captureSequence, extra = {}) => ({ phase: 'effect', generation: 3, captureSequence, captureId,
  captureRole, outcome: 'captured', latencyMs: 7, base64Bytes: 4096, image: 'PRIVATE_IMAGE', pageText: 'PRIVATE_PAGE', url: 'https://private.test/', ...extra });
const assessment = (outcome, requestStage = 'primary_assessment') => ({ phase: 'effect', generation: 3, captureSequence: 1, captureId, requestStage, outcome,
  latencyMs: outcome === 'started' ? 0 : 1200, prompt: 'PRIVATE_PROMPT', response: 'PRIVATE_RESPONSE' });

test('keeps local freshness bytes separate from the frame bound to provider assessment', () => {
  const result = summarizeVisualCaptureFlow([
    capture('provider_evidence', 1), capture('local_freshness_check', 2),
  ], [assessment('started'), assessment('resolved')]);
  assert.deepEqual(result.capturesByRole.provider_evidence, {
    captured: 1, rejected: 0, stale: 0, capture_failed: 0, capturedBytes: 4096, byteSamples: 1,
  });
  assert.deepEqual(result.capturesByRole.local_freshness_check, {
    captured: 1, rejected: 0, stale: 0, capture_failed: 0, capturedBytes: 4096, byteSamples: 1,
  });
  assert.equal(result.localFreshness.captured, 1);
  assert.deepEqual(result.providerBinding, {
    providerStarts: 1, matchedStarts: 1, unmatchedStarts: 0, ambiguousStarts: 0, uncorrelatedStarts: 0,
    unmatchedSettlements: 0, uncorrelatedSettlements: 0, malformedCaptureEvents: 0,
    requestsByStage: { primary_assessment: { started: 1, resolved: 1, failed: 0 } },
    httpTransportsByStage: {},
  });
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.equal(result.releaseMeasurement.matchedReferenceRetirements, 0);
  assert.equal(result.releaseMeasurement.unmatchedReferenceRetirements, 0);
});

test('correlates local freshness reference retirement without claiming physical memory release', () => {
  const localFrame = capture('local_freshness_check', 2);
  const release = { phase: 'effect', generation: 3, captureSequence: 2, captureId,
    captureRole: 'local_freshness_check', releasePoint: 'freshness_check_complete', base64Bytes: 4096, retentionMs: 8 };
  const result = summarizeVisualCaptureFlow([localFrame], [], [release]);
  assert.equal(result.releaseMeasurement.matchedReferenceRetirements, 1);
  assert.equal(result.releaseMeasurement.unmatchedReferenceRetirements, 0);
  assert.deepEqual(result.releaseMeasurement.byRole.local_freshness_check,
    { references: 1, releasedBase64Bytes: 4096, retentionMsTotal: 8 });
  assert.deepEqual(result.releaseMeasurement.instrumentedPaths, ['local_freshness_check', 'effect.assessment', 'completion.assessment', 'pre_action_effect', 'recovery.planning']);
  assert.match(result.releaseMeasurement.scope, /not heap measurements, zeroization/);
  assert.match(result.releaseMeasurement.scope, /absence of an event does not prove absence of a retained reference/);
});

test('correlates provider effect frame retirement after assessment or early discard', () => {
  const frame = capture('provider_evidence', 5);
  const release = { phase: 'effect', generation: 3, captureSequence: 5, captureId,
    captureRole: 'provider_evidence', releasePoint: 'provider_assessment_complete', base64Bytes: 4096, retentionMs: 1200 };
  const result = summarizeVisualCaptureFlow([frame], [
    { ...assessment('started'), captureSequence: 5 }, { ...assessment('resolved'), captureSequence: 5 },
  ], [release]);
  assert.equal(result.releaseMeasurement.matchedReferenceRetirements, 1);
  assert.deepEqual(result.releaseMeasurement.byRole.provider_evidence,
    { references: 1, releasedBase64Bytes: 4096, retentionMsTotal: 1200 });
  assert.deepEqual(result.releaseMeasurement.instrumentedPaths, ['local_freshness_check', 'effect.assessment', 'completion.assessment', 'pre_action_effect', 'recovery.planning']);
});

test('keeps completion screenshot retirement correlated to the completion assessment', () => {
  const completionFrame = { ...capture('provider_evidence', 6), phase: 'completion' };
  const completionEvent = { phase: 'completion', generation: 3, captureSequence: 6, captureId,
    requestStage: 'primary_assessment', outcome: 'started' };
  const release = { ...completionFrame, releasePoint: 'provider_assessment_complete', base64Bytes: 4096, retentionMs: 2500 };
  const result = summarizeVisualCaptureFlow([completionFrame], [completionEvent], [release]);
  assert.equal(result.releaseMeasurement.matchedReferenceRetirements, 1);
  assert.equal(result.releaseMeasurement.unmatchedReferenceRetirements, 0);
  assert.deepEqual(result.releaseMeasurement.byRole.provider_evidence,
    { references: 1, releasedBase64Bytes: 4096, retentionMsTotal: 2500 });
});

test('counts completion review requests and HTTP attempts by stage for the same captured frame', () => {
  const frame = { ...capture('provider_evidence', 6), phase: 'completion' };
  const request = (requestStage, outcome) => ({ ...frame, requestStage, outcome });
  const result = summarizeVisualCaptureFlow([frame], [
    request('primary_assessment', 'started'), request('primary_assessment', 'resolved'),
    request('independent_visual_reading', 'started'), request('independent_visual_reading', 'resolved'),
    request('independent_completion_review', 'started'), request('independent_completion_review', 'failed'),
  ], [], [
    { visualRequestStage: 'primary_assessment', outcome: 'ok', imageCount: 1, imageBase64Bytes: 4096,
      visualCaptureId: 'a'.repeat(32), visualCapturePresent: true, visualPayloadMatchesFrame: true },
    { visualRequestStage: 'independent_visual_reading', outcome: 'timeout', imageCount: 1, imageBase64Bytes: 4096,
      visualCaptureId: 'a'.repeat(32), visualCapturePresent: true },
    { visualRequestStage: 'independent_completion_review', outcome: 'ok', imageCount: 1, imageBase64Bytes: 4096,
      visualCaptureId: 'a'.repeat(32), visualCapturePresent: true, visualPayloadMatchesFrame: false },
    { visualRequestStage: 'untrusted_stage', outcome: 'ok', imageCount: 1, imageBase64Bytes: 4096 },
    { visualRequestStage: 'primary_assessment', outcome: 'PRIVATE', imageCount: 1, imageBase64Bytes: 1 },
  ]);
  assert.deepEqual(result.providerBinding.requestsByStage, {
    primary_assessment: { started: 1, resolved: 1, failed: 0 },
    independent_visual_reading: { started: 1, resolved: 1, failed: 0 },
    independent_completion_review: { started: 1, resolved: 0, failed: 1 },
  });
  assert.equal(result.providerBinding.providerStarts, 3);
  assert.equal(result.providerBinding.matchedStarts, 3);
  assert.deepEqual(result.providerBinding.httpTransportsByStage, {
    primary_assessment: { attempts: 1, outcomes: { ok: 1 }, imageCount: 1, imageBase64Bytes: 4096, captureReferencePresent: 1, captureCorrelated: 1, payloadMatchesFrame: 1, payloadMismatchesFrame: 0, payloadMatchMissing: 0 },
    independent_visual_reading: { attempts: 1, outcomes: { timeout: 1 }, imageCount: 1, imageBase64Bytes: 4096, captureReferencePresent: 1, captureCorrelated: 1, payloadMatchesFrame: 0, payloadMismatchesFrame: 0, payloadMatchMissing: 1 },
    independent_completion_review: { attempts: 1, outcomes: { ok: 1 }, imageCount: 1, imageBase64Bytes: 4096, captureReferencePresent: 1, captureCorrelated: 1, payloadMatchesFrame: 0, payloadMismatchesFrame: 1, payloadMatchMissing: 0 },
    unclassified: { attempts: 1, outcomes: { ok: 1 }, imageCount: 1, imageBase64Bytes: 4096, captureReferencePresent: 0, captureCorrelated: 0, payloadMatchesFrame: 0, payloadMismatchesFrame: 0, payloadMatchMissing: 1 },
  });
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});

test('correlates recovery planning screenshot retirement without treating it as an effect assessment', () => {
  const recoveryFrame = { ...capture('provider_evidence', 7), phase: 'recovery' };
  const release = { ...recoveryFrame, releasePoint: 'provider_assessment_complete', base64Bytes: 8192, retentionMs: 3400 };
  const result = summarizeVisualCaptureFlow([recoveryFrame], [], [release]);
  assert.equal(result.releaseMeasurement.matchedReferenceRetirements, 1);
  assert.equal(result.releaseMeasurement.unmatchedReferenceRetirements, 0);
  assert.equal(result.providerBinding.providerStarts, 0);
  assert.deepEqual(result.releaseMeasurement.byRole.provider_evidence,
    { references: 1, releasedBase64Bytes: 8192, retentionMsTotal: 3400 });
});

test('reports missing provider-frame bindings without counting a local-only frame as provider evidence', () => {
  const result = summarizeVisualCaptureFlow([
    capture('local_freshness_check', 1), capture('untrusted-role', 2),
    { ...capture('provider_evidence', 0), captureId: 'bad-id' },
  ], [assessment('started'), { ...assessment('resolved'), captureId: 'bad-id' }]);
  assert.equal(result.localFreshness.captured, 1);
  assert.equal(result.capturesByRole.unclassified.captured, 1);
  assert.equal(result.providerBinding.matchedStarts, 0);
  assert.equal(result.providerBinding.unmatchedStarts, 1);
  assert.equal(result.providerBinding.uncorrelatedSettlements, 1);
  assert.equal(result.providerBinding.malformedCaptureEvents, 1);
});


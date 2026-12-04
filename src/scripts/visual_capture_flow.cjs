'use strict';

const roles = new Set(['provider_evidence', 'local_freshness_check']);
const captureOutcomes = new Set(['captured', 'rejected', 'stale', 'capture_failed']);
const assessmentOutcomes = new Set(['started', 'resolved', 'failed']);
const assessmentStages = new Set(['primary_assessment', 'independent_visual_reading', 'independent_completion_review']);
const transportOutcomes = new Set(['ok', 'error', 'format_rejected', 'http_error', 'timeout', 'cancelled', 'other']);

function eventKey(event) {
  return Number.isSafeInteger(event?.generation) && event.generation > 0 &&
    Number.isSafeInteger(event?.captureSequence) && event.captureSequence > 0 &&
    typeof event?.captureId === 'string' && /^[a-f\d]{32}$/.test(event.captureId) &&
    ['effect', 'completion', 'recovery'].includes(event.phase)
    ? `${event.phase}/${event.generation}/${event.captureSequence}/${event.captureId}` : undefined;
}

function summarizeVisualCaptureFlow(captures, assessments, releases = [], transports = []) {
  const byRole = {};
  const providerFrames = new Map();
  const localFreshnessFrames = new Map();
  let malformedCaptures = 0;
  for (const event of Array.isArray(captures) ? captures : []) {
    if (!event || !captureOutcomes.has(event.outcome)) continue;
    const key = eventKey(event);
    if (!key) malformedCaptures++;
    const role = roles.has(event.captureRole) ? event.captureRole : 'unclassified';
    const counts = byRole[role] ??= { captured: 0, rejected: 0, stale: 0, capture_failed: 0, capturedBytes: 0, byteSamples: 0 };
    counts[event.outcome]++;
    if (event.outcome === 'captured' && Number.isSafeInteger(event.base64Bytes) && event.base64Bytes >= 0) {
      counts.capturedBytes += event.base64Bytes;
      counts.byteSamples++;
    }
    if (key && event.outcome === 'captured' && role === 'provider_evidence') {
      const matches = providerFrames.get(key) ?? [];
      matches.push(event);
      providerFrames.set(key, matches);
    }
    if (key && event.outcome === 'captured' && role === 'local_freshness_check') {
      const matches = localFreshnessFrames.get(key) ?? [];
      matches.push(event);
      localFreshnessFrames.set(key, matches);
    }
  }

  const startsByKey = new Map();
  const settlementCounts = new Map();
  let uncorrelatedProviderStarts = 0;
  let unmatchedProviderStarts = 0;
  let ambiguousProviderStarts = 0;
  let uncorrelatedSettlements = 0;
  let unmatchedSettlements = 0;
  const providerRequestsByStage = {};
  for (const event of Array.isArray(assessments) ? assessments : []) {
    if (!event || !assessmentOutcomes.has(event.outcome)) continue;
    const requestStage = assessmentStages.has(event.requestStage) ? event.requestStage : 'unclassified';
    const stageCounts = providerRequestsByStage[requestStage] ??= { started: 0, resolved: 0, failed: 0 };
    stageCounts[event.outcome]++;
    const key = eventKey(event);
    if (!key) {
      if (event.outcome === 'started') uncorrelatedProviderStarts++;
      else uncorrelatedSettlements++;
      continue;
    }
    if (event.outcome === 'started') {
      const frames = providerFrames.get(key) ?? [];
      if (frames.length === 0) unmatchedProviderStarts++;
      else if (frames.length > 1) ambiguousProviderStarts++;
      const starts = startsByKey.get(key) ?? 0;
      startsByKey.set(key, starts + 1);
    } else {
      const settlements = settlementCounts.get(key) ?? 0;
      settlementCounts.set(key, settlements + 1);
    }
  }

  const httpTransportsByStage = {};
  for (const event of Array.isArray(transports) ? transports : []) {
    if (!event || !transportOutcomes.has(event.outcome)) continue;
    const hasVisualPayload = Number.isSafeInteger(event.imageCount) && event.imageCount > 0;
    if (!hasVisualPayload && !assessmentStages.has(event.visualRequestStage)) continue;
    const stage = assessmentStages.has(event.visualRequestStage) ? event.visualRequestStage : 'unclassified';
    const counts = httpTransportsByStage[stage] ??= { attempts: 0, outcomes: {}, imageCount: 0, imageBase64Bytes: 0, captureReferencePresent: 0, captureCorrelated: 0, payloadMatchesFrame: 0, payloadMismatchesFrame: 0, payloadMatchMissing: 0 };
    counts.attempts++;
    counts.outcomes[event.outcome] = (counts.outcomes[event.outcome] ?? 0) + 1;
    if (Number.isSafeInteger(event.imageCount) && event.imageCount >= 0 && event.imageCount <= 2) counts.imageCount += event.imageCount;
    if (Number.isSafeInteger(event.imageBase64Bytes) && event.imageBase64Bytes >= 0 && event.imageBase64Bytes <= 64 * 1024 * 1024) {
      counts.imageBase64Bytes += event.imageBase64Bytes;
    }
    if (event.visualCapturePresent === true) counts.captureReferencePresent++;
    if (typeof event.visualCaptureId === 'string' && /^[a-f\d]{32}$/.test(event.visualCaptureId)) counts.captureCorrelated++;
    if (event.visualPayloadMatchesFrame === true) counts.payloadMatchesFrame++;
    else if (event.visualPayloadMatchesFrame === false) counts.payloadMismatchesFrame++;
    else counts.payloadMatchMissing++;
  }
  for (const [key, count] of settlementCounts) {
    const starts = startsByKey.get(key) ?? 0;
    if (starts < count) unmatchedSettlements += count - starts;
  }

  const releasedByRole = {};
  let matchedReleases = 0;
  let unmatchedReleases = 0;
  for (const event of Array.isArray(releases) ? releases : []) {
    const key = eventKey(event);
    const role = roles.has(event?.captureRole) ? event.captureRole : undefined;
    const captured = role === 'provider_evidence' ? providerFrames : role === 'local_freshness_check' ? localFreshnessFrames : undefined;
    const candidates = key && captured?.get(key);
    const counts = releasedByRole[role ?? 'unclassified'] ??= { references: 0, releasedBase64Bytes: 0, retentionMsTotal: 0 };
    counts.references++;
    if (Number.isSafeInteger(event?.base64Bytes) && event.base64Bytes >= 0) counts.releasedBase64Bytes += event.base64Bytes;
    if (Number.isSafeInteger(event?.retentionMs) && event.retentionMs >= 0) counts.retentionMsTotal += event.retentionMs;
    if (candidates?.length === 1) matchedReleases++;
    else unmatchedReleases++;
  }

  return {
    capturesByRole: byRole,
    localFreshness: { captured: [...localFreshnessFrames.values()].reduce((sum, rows) => sum + rows.length, 0),
      purpose: 'Local frame fingerprint check after provider latency; not sent to the provider.' },
    providerBinding: {
      providerStarts: [...startsByKey.values()].reduce((sum, count) => sum + count, 0),
      matchedStarts: [...startsByKey.values()].reduce((sum, count) => sum + count, 0) - unmatchedProviderStarts - ambiguousProviderStarts,
      unmatchedStarts: unmatchedProviderStarts,
      ambiguousStarts: ambiguousProviderStarts,
      uncorrelatedStarts: uncorrelatedProviderStarts,
      unmatchedSettlements,
      uncorrelatedSettlements,
      malformedCaptureEvents: malformedCaptures,
      requestsByStage: providerRequestsByStage,
      httpTransportsByStage,
    },
    releaseMeasurement: {
      matchedReferenceRetirements: matchedReleases, unmatchedReferenceRetirements: unmatchedReleases,
      instrumentedPaths: ['local_freshness_check', 'effect.assessment', 'completion.assessment', 'pre_action_effect', 'recovery.planning'],
      byRole: releasedByRole,
      scope: 'The local freshness check, effect/completion assessment, pre-action effect-frame and recovery-planning image host paths emit retirement events. Byte lengths and hold duration are not heap measurements, zeroization, native-copy release or endpoint receipt. Untracked copies beyond these host leases are not measured; absence of an event does not prove absence of a retained reference.'
    },
    scope: 'Aggregated event counts, capture roles and byte totals only. HTTP transport metadata counts client attempts and image payload bytes by closed request stage. payloadMatchesFrame means the exact selected base64 frame string was present in the serialized outbound request body; it does not prove provider-side processing. captureReferencePresent alone does not establish frame identity. Captured provider frames are evidence candidates; local freshness frames are excluded from provider frame counts.'
  };
}

module.exports = { summarizeVisualCaptureFlow };

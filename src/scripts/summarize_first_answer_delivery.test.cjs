const test = require('node:test');
const assert = require('node:assert/strict');
const { distribution, summarizeProviderMetrics, summarizeProviderRunContext, summarizeReports, buildReportForFiles } = require('./summarize_first_answer_delivery.cjs');

function report(file, { scenario = 'conversation', status = 'passed', outcome = 'completed', answerPresent = true, correctVisibleDelivery,
  userEchoMs = 4, assistantFeedbackMs = 8, firstAnswerTextMs = 500,
  firstAnswerRenderFrameMs = firstAnswerTextMs === null ? null : firstAnswerTextMs + 25, terminalMs = 600,
  candidate = { platform: 'darwin-arm64', signed: false, appAsarSha256: 'a'.repeat(64), sidecarSha256: 'b'.repeat(64) },
  host = { osRelease: '25.6.0', cpuModel: 'Apple M2 Pro', logicalCores: 10, totalMemoryMb: 16384 } } = {}) {
  return { file, bytes: Buffer.from(JSON.stringify({ platform: 'darwin', arch: 'arm64', host, candidate, status,
    ...(correctVisibleDelivery === undefined ? {} : { correctVisibleDelivery }),
    realProviderCheck: { provider: 'openai', model: 'gpt-5-mini' },
    realProviderChat: { scenario, syntheticPageOnly: true, outcome, answerPresent, userEchoMs, assistantFeedbackMs,
      firstAssistantTextMs: 10, firstAnswerTextMs, firstAnswerRenderFrameMs, terminalMs },
    sidecarRequestMetrics: { transport: [{ outcome: 'ok' }, { outcome: 'ok' }, { outcome: 'rejected' }] }, screenshotCaptureEvents: 0 })) };
}

test('derives correct-answer latency separately from feedback and terminal bounds', () => {
  const result = summarizeReports([report('one'), report('two', { firstAnswerTextMs: 700, terminalMs: 760 }),
    report('suspended', { outcome: 'suspended', answerPresent: false, firstAnswerTextMs: null })]);
  assert.equal(result.correctVisibleDeliveries, 2);
  assert.deepEqual(result.correctVisibleDeliveryRate, { numerator: 2, denominator: 3, rate: 2 / 3 });
  assert.equal(result.firstAssistantFeedback.p50Ms, 10);
  assert.equal(result.requestEcho.p50Ms, 4);
  assert.equal(result.firstAssistantBubbleFeedback.p50Ms, 8);
  assert.equal(result.records[0].userEchoMs, 4);
  assert.equal(result.records[0].assistantFeedbackMs, 8);
  assert.equal(result.firstCorrectAnswerText.p50Ms, 500);
  assert.equal(result.firstCorrectAnswerText.p95Ms, 700);
  assert.equal(result.requestToCorrectDelivery.p50Ms, 500);
  assert.equal(result.requestToCorrectDelivery.p95Ms, 700);
  assert.equal(result.records[0].requestToCorrectDeliveryMs, 500);
  assert.match(result.requestToDeliveryMethod, /Enter keydown.*completed, correctness-checked/);
  assert.equal(result.firstCorrectAnswerRenderOpportunity.p50Ms, 525);
  assert.equal(result.answerTextToRenderOpportunity.p50Ms, 25);
  assert.equal(result.terminalObservationUpperBound.samples, 3);
  assert.deepEqual(result.terminalObservationCoverage, { attempts: 3, terminalObserved: 3, noTerminalOutcomeObserved: 0 });
  assert.equal(result.terminalObservationByOutcome.completed.samples, 2);
  assert.equal(result.terminalObservationByOutcome.suspended.samples, 1);
  assert.equal(result.terminalObservationByOutcome.suspended.p50Ms, 600);
  assert.equal(result.outcomes.suspended, 1);
  assert.equal(result.records[0].providerCallCount, 2);
});

test('summarizes active-page reads as their own correct-delivery cohort', () => {
  const result = summarizeReports([
    report('active-one', { scenario: 'active-page-read', firstAnswerTextMs: 1200, terminalMs: 1400 }),
    report('active-two', { scenario: 'active-page-read', firstAnswerTextMs: 1600, terminalMs: 1800 }),
  ], 'active-page-read');
  assert.equal(result.scenario, 'synthetic-active-page-read');
  assert.equal(result.correctVisibleDeliveries, 2);
  assert.equal(result.requestToCorrectDelivery.p50Ms, 1200);
  assert.equal(result.requestToCorrectDelivery.p95Ms, 1600);
});

test('does not invent terminal latency when the collector has no terminal observation', () => {
  const result = summarizeReports([report('suspended', { outcome: 'suspended', answerPresent: false, firstAnswerTextMs: null }),
    report('collector-timeout', { outcome: 'not_terminal_observed', answerPresent: false, firstAnswerTextMs: null, terminalMs: null }),
    report('failed', { outcome: 'failed', answerPresent: false, firstAnswerTextMs: null })]);
  assert.deepEqual(result.terminalObservationCoverage, { attempts: 3, terminalObserved: 2, noTerminalOutcomeObserved: 1 });
  assert.deepEqual(result.terminalObservationByOutcome, {
    failed: { samples: 1, p50Ms: 600, p95Ms: 600, minMs: 600, maxMs: 600, standardDeviationMs: 0 },
    suspended: { samples: 1, p50Ms: 600, p95Ms: 600, minMs: 600, maxMs: 600, standardDeviationMs: 0 },
  });
});

test('separates correctness evidence from answer-latency availability', () => {
  const reports = [report('wrong', { answerPresent: false }), report('review-rejected', { correctVisibleDelivery: false }),
    report('collector-failed', { status: 'failed' }),
    report('missing-timing', { firstAnswerTextMs: null })];
  const result = summarizeReports(reports);
  assert.equal(result.correctVisibleDeliveries, 1);
  assert.equal(result.firstCorrectAnswerText, null);
  assert.equal(result.requestToCorrectDelivery, null);
  assert.equal(result.records.filter(record => record.validCorrectDelivery).length, 1);
  assert.equal(result.records.find(record => record.evidence === 'missing-timing').answerTimingAvailable, false);
  assert.equal(result.terminalObservationUpperBound.samples, 4);
  assert.equal(result.terminalObservationCoverage.terminalObserved, 4);
  assert.equal(result.terminalObservationByOutcome.completed.samples, 4);
});

test('keeps render opportunity evidence separate when it was not observed', () => {
  const result = summarizeReports([report('no-frame', { firstAnswerRenderFrameMs: null })]);
  assert.equal(result.correctVisibleDeliveries, 1);
  assert.equal(result.firstCorrectAnswerRenderOpportunity, null);
  assert.equal(result.answerTextToRenderOpportunity, null);
  assert.equal(result.records[0].firstAnswerRenderFrameMs, null);
});

test('preserves a correct delivery but excludes contradictory answer and render timestamps', () => {
  const result = summarizeReports([report('out-of-order', { firstAnswerTextMs: 500, firstAnswerRenderFrameMs: 475, terminalMs: 450 })]);
  assert.equal(result.correctVisibleDeliveries, 1);
  assert.equal(result.requestToCorrectDelivery, null);
  assert.equal(result.firstCorrectAnswerText, null);
  assert.equal(result.firstCorrectAnswerRenderOpportunity, null);
  assert.equal(result.terminalObservationUpperBound.p50Ms, 450);
  assert.equal(result.records[0].answerTimingAvailable, false);
  assert.deepEqual(result.records[0].timingDiagnostics, ['answer_after_terminal', 'render_before_answer']);
  assert.deepEqual(result.timingDiagnosticCounts, { answer_after_terminal: 1, render_before_answer: 1 });
});

test('rejects duplicate inputs and invalid distribution values', () => {
  assert.throws(() => summarizeReports([report('same'), report('same')]), /Duplicate/);
  assert.throws(() => distribution([1, NaN]), /Invalid timing/);
});

test('supports a separate page-read cohort without mixing it into conversation latency', () => {
  const result = summarizeReports([report('read-one', { scenario: 'page-read', firstAnswerTextMs: 1200, terminalMs: 1300 })], 'page-read');
  assert.equal(result.scenario, 'synthetic-page-read');
  assert.equal(result.firstCorrectAnswerText.p50Ms, 1200);
  assert.throws(() => summarizeReports([report('read-one')], 'billing'), /Unsupported/);
});

test('keeps form, navigation and visual outcomes separate for later delivery cohorts', () => {
  for (const scenario of ['form', 'navigation', 'visual']) {
    const result = summarizeReports([report(`${scenario}-suspended`, { scenario, outcome: 'suspended', answerPresent: false, firstAnswerTextMs: null })], scenario);
    assert.equal(result.scenario, `synthetic-${scenario}`);
    assert.equal(result.attempts, 1);
    assert.equal(result.correctVisibleDeliveries, 0);
    assert.deepEqual(result.correctVisibleDeliveryRate, { numerator: 0, denominator: 1, rate: 0 });
    assert.equal(result.firstCorrectAnswerText, null);
  }
});

test('rejects an empty cohort before computing a delivery rate', () => {
  assert.throws(() => summarizeReports([], 'conversation'), /At least one report/);
});

test('retains only closed task failure phase and reason categories in delivery cohorts', () => {
  const input = report('suspended', { outcome: 'suspended', answerPresent: false, firstAnswerTextMs: null });
  const data = JSON.parse(input.bytes.toString('utf8'));
  data.taskFailureDiagnostics = { events: [
    { phase: 'planning', stage: 'planning_request', reasonCode: 'provider_timeout', prompt: 'PRIVATE', error: 'PRIVATE' },
    { phase: 'PRIVATE', stage: 'PRIVATE', reasonCode: 'PRIVATE', error: 'PRIVATE' },
  ] };
  input.bytes = Buffer.from(JSON.stringify(data));
  const result = summarizeReports([input]);
  assert.deepEqual(result.records[0].taskFailureDiagnostics, [
    { phase: 'planning', stage: 'planning_request', reasonCode: 'provider_timeout' },
  ]);
  assert.deepEqual(result.failureDiagnosticCounts, { 'planning/planning_request/provider_timeout': 1 });
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
});

test('builds a separate candidate-bound render-opportunity cohort from selected reports', () => {
  const candidate = { platform: 'darwin-arm64', signed: false, appAsarSha256: 'a'.repeat(64), sidecarSha256: 'b'.repeat(64) };
  const value = buildReportForFiles('conversation', ['run-one.json'], candidate,
    () => report('run-one.json', { firstAnswerRenderFrameMs: 540 }).bytes);
  assert.equal(value.attempts, 1);
  assert.equal(value.firstCorrectAnswerRenderOpportunity.p50Ms, 540);
  assert.deepEqual(value.candidate, candidate);
  assert.equal(value.hardware.fingerprint.length, 64);
  assert.deepEqual(value.excludedPriorRuns, []);
  assert.throws(() => buildReportForFiles('conversation', ['run.json'], { ...candidate, appAsarSha256: 'bad' }, () => report('run.json').bytes), /SHA-256/);
});

test('binds packaged runner reports without an embedded signature field to explicit candidate attestation', () => {
  const candidate = { platform: 'darwin-arm64', signed: false, appAsarSha256: 'a'.repeat(64), sidecarSha256: 'b'.repeat(64) };
  const raw = report('runner-report.json');
  const data = JSON.parse(raw.bytes.toString('utf8'));
  data.candidate = { appAsarSha256: candidate.appAsarSha256, sidecarSha256: candidate.sidecarSha256 };
  raw.bytes = Buffer.from(JSON.stringify(data));
  const value = buildReportForFiles('page-read', ['runner-report.json'], candidate, () => raw.bytes);
  assert.equal(value.attempts, 1);
  assert.deepEqual(value.candidate, candidate);
});

test('rejects mixing a different packaged candidate or hardware cohort', () => {
  const candidate = { platform: 'darwin-arm64', signed: false, appAsarSha256: 'a'.repeat(64), sidecarSha256: 'b'.repeat(64) };
  assert.throws(() => buildReportForFiles('conversation', ['other-app.json'], candidate,
    () => report('other-app.json', { candidate: { ...candidate, appAsarSha256: 'c'.repeat(64) } }).bytes), /different packaged candidate/);
  assert.throws(() => buildReportForFiles('conversation', ['host-one.json', 'host-two.json'], candidate,
    file => report(file, { host: { osRelease: file === 'host-one.json' ? '25.6.0' : 'other',
      cpuModel: 'Apple M2 Pro', logicalCores: 10, totalMemoryMb: 16384 } }).bytes), /different hardware or OS cohort/);
});

test('attributes multiple HTTP attempts to one logical provider request and keeps queue time separate', () => {
  const result = summarizeProviderMetrics({
    cappedAt: 1000,
    entries: [
      { requestSequence: 10, category: 'provider', purpose: 'intent' },
      { requestSequence: 20, category: 'planning', purpose: 'task_reasoning' },
      { requestSequence: 30, category: 'provider' },
    ],
    transport: [
      { requestSequence: 10, outcome: 'format_rejected' },
      { requestSequence: 10, outcome: 'ok' },
      { requestSequence: 20, outcome: 'cancelled' },
      { requestSequence: 30, outcome: 'other' },
      { requestSequence: 99, outcome: 'ok' },
      { outcome: 'ok' },
    ],
    queue: [{ requestSequence: 10, durationMs: 12 }, { requestSequence: 20, durationMs: 35 }, { requestSequence: 20, durationMs: 36 }],
  });
  assert.equal(result.logicalProviderRequestCount, 3);
  assert.equal(result.providerTransportAttemptCount, 6);
  assert.deepEqual(result.byPurpose.intent, { logicalRequests: 1, transportAttempts: 2,
    transportOutcomes: { format_rejected: 1, ok: 1 }, queueWaitCoverage: { unique: 1, missing: 0, ambiguous: 0 },
    queueWait: { samples: 1, p50Ms: 12, p95Ms: 12, minMs: 12, maxMs: 12, standardDeviationMs: 0 },
    queueWaitByStage: { inbox: { samples: 1, p50Ms: 12, p95Ms: 12, minMs: 12, maxMs: 12, standardDeviationMs: 0 }, provider_worker: null } });
  assert.deepEqual(result.byPurpose.task_reasoning.transportOutcomes, { cancelled: 1 });
  assert.deepEqual(result.byPurpose.task_reasoning.queueWaitCoverage, { unique: 0, missing: 0, ambiguous: 1 });
  assert.deepEqual(result.byPurpose.provider.queueWaitCoverage, { unique: 0, missing: 1, ambiguous: 0 });
  assert.deepEqual(result.unmatchedTransportMetrics, { missingSequence: 1, noRequestRecord: 1, ambiguousRequestRecord: 0 });
  assert.equal(result.requestMetricCapacity, 1000);
  assert.equal(result.requestMetricEntries, 3);
  assert.equal(result.requestMetricsMayBeTruncated, false);
});

test('sums unique inbox and provider-worker queue stages into one request-to-delivery queue sample', () => {
  const result = summarizeProviderMetrics({
    entries: [{ requestSequence: 44, category: 'provider', purpose: 'task_reasoning' }],
    transport: [{ requestSequence: 44, outcome: 'ok' }],
    queue: [
      { requestSequence: 44, stage: 'inbox', durationMs: 8 },
      { requestSequence: 44, stage: 'provider_worker', durationMs: 35 },
    ],
  });
  assert.deepEqual(result.byPurpose.task_reasoning.queueWaitCoverage, { unique: 1, missing: 0, ambiguous: 0 });
  assert.deepEqual(result.byPurpose.task_reasoning.queueWait, { samples: 1, p50Ms: 43, p95Ms: 43, minMs: 43, maxMs: 43, standardDeviationMs: 0 });
  assert.deepEqual(result.byPurpose.task_reasoning.queueWaitByStage, {
    inbox: { samples: 1, p50Ms: 8, p95Ms: 8, minMs: 8, maxMs: 8, standardDeviationMs: 0 },
    provider_worker: { samples: 1, p50Ms: 35, p95Ms: 35, minMs: 35, maxMs: 35, standardDeviationMs: 0 },
  });
});

test('keeps a queued provider request with no HTTP attempt in queue latency and request counts', () => {
  const result = summarizeProviderMetrics({
    entries: [{ requestSequence: 55, category: 'planning', purpose: 'task_reasoning', outcome: 'rejected' }],
    transport: [],
    queue: [
      { requestSequence: 55, stage: 'inbox', durationMs: 8 },
      { requestSequence: 55, stage: 'provider_worker', durationMs: 278 },
    ],
  });
  assert.equal(result.logicalProviderRequestCount, 1);
  assert.equal(result.providerTransportAttemptCount, 0);
  assert.deepEqual(result.byPurpose.task_reasoning, {
    logicalRequests: 1,
    transportAttempts: 0,
    transportOutcomes: {},
    queueWaitCoverage: { unique: 1, missing: 0, ambiguous: 0 },
    queueWait: { samples: 1, p50Ms: 286, p95Ms: 286, minMs: 286, maxMs: 286, standardDeviationMs: 0 },
    queueWaitByStage: {
      inbox: { samples: 1, p50Ms: 8, p95Ms: 8, minMs: 8, maxMs: 8, standardDeviationMs: 0 },
      provider_worker: { samples: 1, p50Ms: 278, p95Ms: 278, minMs: 278, maxMs: 278, standardDeviationMs: 0 },
    },
  });
});

test('marks metrics as possibly truncated only when the collector reaches its capacity', () => {
  const result = summarizeProviderMetrics({ cappedAt: 2, entries: [{}, {}], transport: [], queue: [] });
  assert.equal(result.requestMetricsMayBeTruncated, true);
  assert.equal(result.metricArrayCoverage.entries.mayBeTruncated, true);
  assert.equal(result.metricArrayCoverage.transport.mayBeTruncated, false);
});

test('detects overflow independently in provider transport, queue and diagnostic arrays', () => {
  const result = summarizeProviderMetrics({ entries: [{}], transport: [{}, {}], queue: [{}], screenshots: [{}], visualProbes: [],
    capture: { capacities: { entries: 10, transport: 2, queue: 10, screenshots: 10, visualProbes: 10 },
      dropped: { entries: 0, transport: 3, queue: 1, screenshots: 0, visualProbes: 0 } } });
  assert.equal(result.metricArrayCoverage.transport.dropped, 3);
  assert.equal(result.metricArrayCoverage.transport.mayBeTruncated, true);
  assert.equal(result.metricArrayCoverage.queue.dropped, 1);
  assert.equal(result.requestMetricsMayBeTruncated, true);
});

test('marks telemetry incomplete when a metric record could not be parsed without claiming overflow', () => {
  const result = summarizeProviderMetrics({
    entries: [{ requestSequence: 4, category: 'provider', purpose: 'intent' }],
    transport: [],
    queue: [],
    capture: { capacities: { entries: 10, transport: 10, queue: 10, screenshots: 10, visualProbes: 10 },
      dropped: { entries: 0, transport: 0, queue: 0, screenshots: 0, visualProbes: 0 },
      invalid: { entries: 0, transport: 1, queue: 0, screenshots: 0, visualProbes: 0 } },
  });
  assert.equal(result.metricArrayCoverage.transport.invalid, 1);
  assert.equal(result.metricArrayCoverage.transport.mayBeTruncated, false);
  assert.equal(result.metricArrayCoverage.transport.mayBeIncomplete, true);
  assert.equal(result.requestMetricsMayBeTruncated, false);
  assert.equal(result.requestMetricsMayBeIncomplete, true);
});

test('summarizes provider configuration without endpoint, credential, prompt or schema contents', () => {
  const result = summarizeProviderRunContext({ entries: [
    { requestSequence: 4, category: 'provider', purpose: 'task_reasoning', provider: 'ollama', model: 'gemma4:31b-cloud',
      endpoint: 'http://127.0.0.1:11434/api?PRIVATE_ENDPOINT', prompt: 'PRIVATE_PROMPT', schema: { secret: 'PRIVATE_SCHEMA' },
      endpointClass: 'loopback', endpointFingerprint: 'a'.repeat(64), processing: 'unverified', schemaConfigured: true, requestTimeoutMs: 90_000, outcome: 'resolved' },
    { requestSequence: 5, category: 'provider', provider: 'openai', model: 'gpt-5-mini', endpointClass: 'fixed_remote',
      processing: 'remote', schemaConfigured: false, outputTokenLimit: 2048, outcome: 'rejected' },
    { requestSequence: 6, category: 'provider', purpose: 'conversation' },
  ] });
  assert.equal(result.requestCount, 3);
  assert.equal(result.annotatedRequestCount, 2);
  assert.equal(result.missingContextCount, 1);
  assert.deepEqual(result.records[0], { requestSequence: 4, provider: 'ollama', model: 'gemma4:31b-cloud',
    endpointClass: 'loopback', endpointFingerprint: 'a'.repeat(64), processing: 'unverified', purpose: 'task_reasoning', schemaConfigured: true,
    requestTimeoutMs: 90_000, outcome: 'resolved' });
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_ENDPOINT|PRIVATE_PROMPT|PRIVATE_SCHEMA|127\.0\.0\.1/);
});

test('does not guess purpose or queue attribution for duplicate request records', () => {
  const result = summarizeProviderMetrics({ entries: [
    { requestSequence: 7, category: 'provider', purpose: 'conversation' },
    { requestSequence: 7, category: 'provider', purpose: 'task_review' },
  ], transport: [{ requestSequence: 7, outcome: 'ok' }], queue: [
    { requestSequence: 7, durationMs: 5 }, { requestSequence: 7, durationMs: 9 },
  ] });
  assert.equal(result.logicalProviderRequestCount, 0);
  assert.deepEqual(result.byPurpose, {});
  assert.deepEqual(result.unmatchedTransportMetrics, { missingSequence: 0, noRequestRecord: 0, ambiguousRequestRecord: 1 });
  assert.deepEqual(result.unmatchedQueueMetrics, { missingSequence: 0, noRequestRecord: 0, ambiguousRequestRecord: 2, nonProviderRequest: 0 });
});

test('counts queue metrics that cannot be attributed to one provider request', () => {
  const result = summarizeProviderMetrics({
    entries: [
      { requestSequence: 7, category: 'planning', purpose: 'task_reasoning' },
      { requestSequence: 7, category: 'planning', purpose: 'task_effect' },
      { requestSequence: 8, category: 'action' },
    ],
    transport: [],
    queue: [
      { durationMs: 1 },
      { requestSequence: 99, durationMs: 2 },
      { requestSequence: 7, stage: 'inbox', durationMs: 3 },
      { requestSequence: 8, stage: 'inbox', durationMs: 4 },
    ],
  });
  assert.deepEqual(result.unmatchedQueueMetrics, {
    missingSequence: 1,
    noRequestRecord: 1,
    ambiguousRequestRecord: 1,
    nonProviderRequest: 1,
  });
});

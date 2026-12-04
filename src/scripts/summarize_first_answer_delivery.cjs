/* Summarize first answer text in the DOM separately from progress feedback and
 * the terminal observation bound. Only correct completed synthetic deliveries
 * contribute to answer-latency distributions. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { selectTaskFailureDiagnostics } = require('./completion_diagnostics.cjs');

const directory = path.resolve('docs/evidence/complete-agent-architecture/boot-external-models-20261129');
const filesByScenario = {
  conversation: [3, 4, 5].map(n => `real-openai-conversation-first-text-${n}.json`),
  'page-read': [1, 2, 3].map(n => `real-openai-page-read-first-answer-${n}.json`),
};
const supportedScenarios = new Set(['conversation', 'page-read', 'active-page-read', 'form', 'navigation', 'visual']);

function distribution(values) {
  if (!values.length) return null;
  assert.ok(values.every(value => Number.isFinite(value) && value >= 0), 'Invalid timing value');
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  const rank = percentile => sorted[Math.ceil(sorted.length * percentile) - 1];
  return { samples: sorted.length, p50Ms: rank(0.5), p95Ms: rank(0.95), minMs: sorted[0], maxMs: sorted.at(-1),
    standardDeviationMs: Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length) };
}

const METRIC_PURPOSES = new Set(['intent', 'intent_triage', 'history', 'page_answer', 'conversation', 'task_reasoning', 'task_effect',
  'task_completion', 'task_review_intent', 'task_review', 'task_visual_triage']);
const METRIC_CATEGORIES = new Set(['observation', 'planning', 'provider', 'assessment', 'action', 'other']);
function projectTaskFailureDiagnostics(value) {
  const events = Array.isArray(value?.events) ? value.events.slice(0, 128) : [];
  return selectTaskFailureDiagnostics(events.map(row => ({ ...row, event: 'agent-task-failed' })));
}

/** Keep logical IPC requests distinct from HTTP attempts. Several provider
 * transports may belong to one request (for example schema fallback), and
 * counters must expose unmatched diagnostics rather than guess their owner. */
function summarizeProviderMetrics(metrics) {
  if (!metrics || typeof metrics !== 'object') return null;
  const entries = Array.isArray(metrics.entries) ? metrics.entries : [];
  const transports = Array.isArray(metrics.transport) ? metrics.transport : [];
  const queues = Array.isArray(metrics.queue) ? metrics.queue : [];
  const capture = metrics.capture && typeof metrics.capture === 'object' ? metrics.capture : {};
  const capacities = capture.capacities && typeof capture.capacities === 'object' ? capture.capacities : {};
  const dropped = capture.dropped && typeof capture.dropped === 'object' ? capture.dropped : {};
  const invalid = capture.invalid && typeof capture.invalid === 'object' ? capture.invalid : {};
  const arrayCounts = { entries: entries.length, transport: transports.length, queue: queues.length,
    screenshots: Array.isArray(metrics.screenshots) ? metrics.screenshots.length : 0,
    visualProbes: Array.isArray(metrics.visualProbes) ? metrics.visualProbes.length : 0 };
  const metricArrayCoverage = Object.fromEntries(Object.entries(arrayCounts).map(([kind, count]) => {
    const configuredCapacity = capacities[kind];
    const capacity = Number.isSafeInteger(configuredCapacity) && configuredCapacity > 0 ? configuredCapacity :
      Number.isSafeInteger(metrics.cappedAt) && metrics.cappedAt > 0 ? metrics.cappedAt : null;
    const droppedCount = Number.isSafeInteger(dropped[kind]) && dropped[kind] >= 0 ? dropped[kind] : 0;
    const invalidCount = Number.isSafeInteger(invalid[kind]) && invalid[kind] >= 0 ? invalid[kind] : 0;
    const mayBeTruncated = droppedCount > 0 || (capacity !== null && count >= capacity);
    return [kind, { samples: count, capacity, dropped: droppedCount, invalid: invalidCount,
      mayBeTruncated, mayBeIncomplete: mayBeTruncated || invalidCount > 0 }];
  }));
  const entriesBySequence = new Map();
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry?.requestSequence) || entry.requestSequence < 1) continue;
    const bucket = entriesBySequence.get(entry.requestSequence) ?? [];
    bucket.push(entry);
    entriesBySequence.set(entry.requestSequence, bucket);
  }
  const queueBySequence = new Map();
  for (const queue of queues) {
    if (!Number.isSafeInteger(queue?.requestSequence) || queue.requestSequence < 1) continue;
    const bucket = queueBySequence.get(queue.requestSequence) ?? [];
    const stage = queue.stage ?? 'inbox';
    bucket.push({ stage: ['inbox', 'provider_worker'].includes(stage) ? stage : 'invalid', durationMs: queue.durationMs });
    queueBySequence.set(queue.requestSequence, bucket);
  }

  const purposes = new Map();
  const unmatched = { missingSequence: 0, noRequestRecord: 0, ambiguousRequestRecord: 0 };
  const unmatchedQueue = { missingSequence: 0, noRequestRecord: 0, ambiguousRequestRecord: 0, nonProviderRequest: 0 };
  for (const queue of queues) {
    const sequence = queue?.requestSequence;
    if (!Number.isSafeInteger(sequence) || sequence < 1) { unmatchedQueue.missingSequence++; continue; }
    const matches = entriesBySequence.get(sequence) ?? [];
    if (matches.length === 0) { unmatchedQueue.noRequestRecord++; continue; }
    if (matches.length !== 1) { unmatchedQueue.ambiguousRequestRecord++; continue; }
    const entry = matches[0];
    if (!['provider', 'planning'].includes(entry.category) && !METRIC_PURPOSES.has(entry.purpose)) unmatchedQueue.nonProviderRequest++;
  }
  const purposeRow = purpose => purposes.get(purpose) ?? { logicalRequests: new Set(), queueSequences: new Set(), missingQueueWait: 0,
    ambiguousQueueWait: 0, transportAttempts: 0, transportOutcomes: {}, queueWaitSamplesMs: [],
    queueWaitStageSamplesMs: { inbox: [], provider_worker: [] } };
  const includeQueueWait = (row, sequence) => {
    if (row.queueSequences.has(sequence)) return;
    row.queueSequences.add(sequence);
    const requestQueue = queueBySequence.get(sequence);
    if (!requestQueue?.length) row.missingQueueWait++;
    else {
      const stageCounts = new Map();
      for (const item of requestQueue) stageCounts.set(item.stage, (stageCounts.get(item.stage) ?? 0) + 1);
      const valid = requestQueue.every(item => item.stage !== 'invalid' && stageCounts.get(item.stage) === 1 &&
        Number.isFinite(item.durationMs) && item.durationMs >= 0 && item.durationMs <= 900_000);
      if (!valid) row.ambiguousQueueWait++;
      else {
        row.queueWaitSamplesMs.push(requestQueue.reduce((sum, item) => sum + item.durationMs, 0));
        for (const item of requestQueue) row.queueWaitStageSamplesMs[item.stage].push(item.durationMs);
      }
    }
  };

  // Count external-provider requests from the IPC record, not from HTTP
  // attempts. A request cancelled while still queued can have queue evidence
  // and no transport at all, and must remain visible in the latency cohort.
  for (const [sequence, matches] of entriesBySequence) {
    if (matches.length !== 1) continue;
    const entry = matches[0];
    if (!['provider', 'planning'].includes(entry.category) && !METRIC_PURPOSES.has(entry.purpose)) continue;
    const purpose = METRIC_PURPOSES.has(entry.purpose) ? entry.purpose :
      METRIC_CATEGORIES.has(entry.category) ? entry.category : 'unclassified';
    const row = purposeRow(purpose);
    row.logicalRequests.add(sequence);
    includeQueueWait(row, sequence);
    purposes.set(purpose, row);
  }

  for (const transport of transports) {
    const sequence = transport?.requestSequence;
    if (!Number.isSafeInteger(sequence) || sequence < 1) { unmatched.missingSequence++; continue; }
    const matches = entriesBySequence.get(sequence) ?? [];
    if (matches.length === 0) { unmatched.noRequestRecord++; continue; }
    if (matches.length !== 1) { unmatched.ambiguousRequestRecord++; continue; }
    const entry = matches[0];
    const purpose = METRIC_PURPOSES.has(entry.purpose) ? entry.purpose :
      METRIC_CATEGORIES.has(entry.category) ? entry.category : 'unclassified';
    const row = purposeRow(purpose);
    row.logicalRequests.add(sequence);
    row.transportAttempts++;
    const outcome = ['ok', 'error', 'format_rejected', 'http_error', 'timeout', 'cancelled', 'other'].includes(transport.outcome) ? transport.outcome : 'unclassified';
    row.transportOutcomes[outcome] = (row.transportOutcomes[outcome] ?? 0) + 1;
    includeQueueWait(row, sequence);
    purposes.set(purpose, row);
  }

  const byPurpose = Object.fromEntries([...purposes.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([purpose, row]) => [purpose, {
    logicalRequests: row.logicalRequests.size,
    transportAttempts: row.transportAttempts,
    transportOutcomes: row.transportOutcomes,
    queueWaitCoverage: { unique: row.queueWaitSamplesMs.length, missing: row.missingQueueWait, ambiguous: row.ambiguousQueueWait },
    queueWait: distribution(row.queueWaitSamplesMs),
    queueWaitByStage: Object.fromEntries(Object.entries(row.queueWaitStageSamplesMs).map(([stage, values]) => [stage, distribution(values)])),
  }]));
  return { logicalProviderRequestCount: Object.values(byPurpose).reduce((sum, row) => sum + row.logicalRequests, 0),
    providerTransportAttemptCount: transports.length, byPurpose, unmatchedTransportMetrics: unmatched,
    unmatchedQueueMetrics: unmatchedQueue,
    requestMetricEntries: entries.length,
    requestMetricCapacity: Number.isSafeInteger(metrics.cappedAt) && metrics.cappedAt > 0 ? metrics.cappedAt : null,
    metricArrayCoverage,
    requestMetricsMayBeTruncated: Object.values(metricArrayCoverage).some(row => row.mayBeTruncated),
    requestMetricsMayBeIncomplete: Object.values(metricArrayCoverage).some(row => row.mayBeIncomplete) };
}

function summarizeProviderRunContext(metrics) {
  const entries = Array.isArray(metrics?.entries) ? metrics.entries : [];
  const providerRequests = entries.filter(entry => entry?.category === 'provider' || entry?.category === 'planning');
  const records = providerRequests.filter(entry => ['ollama', 'anthropic', 'gemini', 'openai', 'embedded'].includes(entry.provider)).map(entry => ({
    ...(Number.isSafeInteger(entry.requestSequence) && entry.requestSequence > 0 ? { requestSequence: entry.requestSequence } : {}),
    provider: entry.provider,
    ...(typeof entry.model === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(entry.model) ? { model: entry.model } : {}),
    endpointClass: ['fixed_remote', 'loopback', 'configured', 'none'].includes(entry.endpointClass) ? entry.endpointClass : 'unknown',
    ...(typeof entry.endpointFingerprint === 'string' && /^[a-f0-9]{64}$/.test(entry.endpointFingerprint) ? { endpointFingerprint: entry.endpointFingerprint } : {}),
    processing: ['local', 'remote', 'unverified'].includes(entry.processing) ? entry.processing : 'unknown',
    ...(METRIC_PURPOSES.has(entry.purpose) ? { purpose: entry.purpose } : {}),
    ...(typeof entry.schemaConfigured === 'boolean' ? { schemaConfigured: entry.schemaConfigured } : {}),
    ...(Number.isFinite(entry.temperature) && entry.temperature >= 0 && entry.temperature <= 2 ? { temperature: entry.temperature } : {}),
    ...(Number.isSafeInteger(entry.outputTokenLimit) && entry.outputTokenLimit > 0 && entry.outputTokenLimit <= 200_000 ? { outputTokenLimit: entry.outputTokenLimit } : {}),
    ...(Number.isSafeInteger(entry.requestTimeoutMs) && entry.requestTimeoutMs > 0 ? { requestTimeoutMs: entry.requestTimeoutMs } : {}),
    outcome: ['resolved', 'rejected', 'provider_failed'].includes(entry.outcome) ? entry.outcome : 'unknown',
  }));
  return { requestCount: providerRequests.length, annotatedRequestCount: records.length,
    missingContextCount: providerRequests.length - records.length, records,
    scope: 'Provider/model labels, endpoint class and caller-visible settings only; raw endpoint, credentials, prompts, schemas, page content and frames are excluded. Processing for Ollama remains unverified.' };
}

function summarizeReports(entries, scenario = 'conversation') {
  assert.ok(Array.isArray(entries) && entries.length > 0, 'At least one report is required');
  assert.ok(supportedScenarios.has(scenario), 'Unsupported scenario');
  assert.equal(new Set(entries.map(entry => entry.file)).size, entries.length, 'Duplicate report');
  const records = entries.map(({ file, bytes }) => {
    const report = JSON.parse(bytes.toString('utf8'));
    const chat = report.realProviderChat;
    const outcome = chat?.outcome ?? report.lastObservedChat?.terminalOutcome ?? 'not_terminal_observed';
    const answerCheckPassed = typeof report.correctVisibleDelivery === 'boolean' ? report.correctVisibleDelivery : report.status === 'passed';
    const validCorrectDelivery = answerCheckPassed && report.realProviderCheck?.provider === 'openai' &&
      report.realProviderCheck?.model === 'gpt-5-mini' && chat?.scenario === scenario &&
      chat.syntheticPageOnly === true && outcome === 'completed' && chat.answerPresent === true;
    const answerTextMs = Number.isFinite(chat?.firstAnswerTextMs) ? chat.firstAnswerTextMs : null;
    const renderFrameMs = Number.isFinite(chat?.firstAnswerRenderFrameMs) ? chat.firstAnswerRenderFrameMs : null;
    const terminalMs = Number.isFinite(chat?.terminalMs) ? chat.terminalMs : null;
    const timingDiagnostics = [];
    if (answerTextMs !== null && answerTextMs < 0) timingDiagnostics.push('negative_answer_timestamp');
    if (renderFrameMs !== null && renderFrameMs < 0) timingDiagnostics.push('negative_render_timestamp');
    if (terminalMs !== null && terminalMs < 0) timingDiagnostics.push('negative_terminal_timestamp');
    if (answerTextMs !== null && answerTextMs >= 0 && terminalMs !== null && terminalMs >= 0 && answerTextMs > terminalMs) {
      timingDiagnostics.push('answer_after_terminal');
    }
    if (answerTextMs !== null && answerTextMs >= 0 && renderFrameMs !== null && renderFrameMs >= 0 && renderFrameMs < answerTextMs) {
      timingDiagnostics.push('render_before_answer');
    }
    const answerTimingValid = validCorrectDelivery && answerTextMs !== null && answerTextMs >= 0 &&
      !timingDiagnostics.includes('answer_after_terminal') && !timingDiagnostics.includes('negative_answer_timestamp');
    const renderTimingValid = answerTimingValid && renderFrameMs !== null && renderFrameMs >= answerTextMs &&
      !timingDiagnostics.includes('negative_render_timestamp') && !timingDiagnostics.includes('render_before_answer');
    const terminalTimingValid = terminalMs !== null && terminalMs >= 0 && !timingDiagnostics.includes('negative_terminal_timestamp');
    const firstAssistantFeedbackMs = Number.isFinite(chat?.firstAssistantTextMs) ? chat.firstAssistantTextMs :
      Number.isFinite(chat?.assistantFeedbackMs) ? chat.assistantFeedbackMs : null;
    const userEchoMs = Number.isFinite(chat?.userEchoMs) && chat.userEchoMs >= 0 ? chat.userEchoMs : null;
    const assistantFeedbackMs = Number.isFinite(chat?.assistantFeedbackMs) && chat.assistantFeedbackMs >= 0
      ? chat.assistantFeedbackMs : null;
    return { evidence: file, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), collectorStatus: report.status,
      outcome, answerPresent: chat?.answerPresent === true, validCorrectDelivery,
      answerTimingAvailable: answerTimingValid,
      timingDiagnostics,
      userEchoMs,
      assistantFeedbackMs,
      firstAssistantTextMs: Number.isFinite(firstAssistantFeedbackMs) && firstAssistantFeedbackMs >= 0 ? firstAssistantFeedbackMs : null,
      firstAnswerTextMs: answerTimingValid ? answerTextMs : null,
      requestToCorrectDeliveryMs: answerTimingValid ? answerTextMs : null,
      firstAnswerRenderFrameMs: renderTimingValid ? renderFrameMs : null,
      answerTextToRenderFrameMs: renderTimingValid ? renderFrameMs - answerTextMs : null,
      terminalObservationUpperBoundMs: terminalTimingValid ? terminalMs : null,
      answerToTerminalMs: answerTimingValid && terminalTimingValid && terminalMs >= answerTextMs ? terminalMs - answerTextMs : null,
      providerCallCount: report.sidecarRequestMetrics?.transport?.filter(item => item.outcome === 'ok').length ?? null,
      providerActivity: summarizeProviderMetrics(report.sidecarRequestMetrics),
      providerRunContext: summarizeProviderRunContext(report.sidecarRequestMetrics),
      taskFailureDiagnostics: projectTaskFailureDiagnostics(report.taskFailureDiagnostics),
      screenshotEvents: report.screenshotCaptureEvents ?? null };
  });
  const correct = records.filter(record => record.validCorrectDelivery);
  const countBy = key => Object.fromEntries([...new Set(records.map(record => record[key]))].map(value => [value, records.filter(record => record[key] === value).length]));
  const failureDiagnosticCounts = {};
  for (const record of records) for (const diagnostic of record.taskFailureDiagnostics) {
    const key = [diagnostic.phase, diagnostic.stage ?? 'unspecified', diagnostic.reasonCode].join('/');
    failureDiagnosticCounts[key] = (failureDiagnosticCounts[key] ?? 0) + 1;
  }
  const timingDiagnosticCounts = {};
  for (const record of records) for (const diagnostic of record.timingDiagnostics) {
    timingDiagnosticCounts[diagnostic] = (timingDiagnosticCounts[diagnostic] ?? 0) + 1;
  }
  const terminalObserved = records.filter(record => Number.isFinite(record.terminalObservationUpperBoundMs));
  const terminalObservationByOutcome = Object.fromEntries([...new Set(terminalObserved.map(record => record.outcome))]
    .sort().map(outcome => [outcome, distribution(terminalObserved
      .filter(record => record.outcome === outcome)
      .map(record => record.terminalObservationUpperBoundMs))]));
  return { schemaVersion: 1, scenario: `synthetic-${scenario}`, provider: 'openai', model: 'gpt-5-mini',
    attempts: records.length, correctVisibleDeliveries: correct.length,
    correctVisibleDeliveryRate: { numerator: correct.length, denominator: records.length, rate: correct.length / records.length },
    requestToCorrectDelivery: distribution(correct.map(record => record.requestToCorrectDeliveryMs).filter(Number.isFinite)),
    requestToDeliveryMethod: 'Elapsed from non-shift Enter keydown in the renderer composer to first MutationObserver observation of non-empty answer text; only completed, correctness-checked deliveries contribute. This is a DOM timing, not proof of physical display.',
    outcomes: countBy('outcome'), collectorStatuses: countBy('collectorStatus'),
    failureDiagnosticCounts,
    timingDiagnosticCounts,
    requestEcho: distribution(records.map(record => record.userEchoMs).filter(Number.isFinite)),
    firstAssistantBubbleFeedback: distribution(records.map(record => record.assistantFeedbackMs).filter(Number.isFinite)),
    firstAssistantFeedback: distribution(records.map(record => record.firstAssistantTextMs).filter(Number.isFinite)),
    firstCorrectAnswerText: distribution(correct.map(record => record.firstAnswerTextMs).filter(Number.isFinite)),
    firstCorrectAnswerRenderOpportunity: distribution(correct.map(record => record.firstAnswerRenderFrameMs).filter(Number.isFinite)),
    answerTextToRenderOpportunity: distribution(correct.map(record => record.answerTextToRenderFrameMs).filter(Number.isFinite)),
    terminalObservationCoverage: { attempts: records.length, terminalObserved: terminalObserved.length,
      noTerminalOutcomeObserved: records.length - terminalObserved.length },
    terminalObservationUpperBound: distribution(terminalObserved.map(record => record.terminalObservationUpperBoundMs)),
    terminalObservationByOutcome,
    answerToTerminalObservation: distribution(correct.map(record => record.answerToTerminalMs).filter(Number.isFinite)),
    records, limits: ['three samples from one task on one host; p95 is the maximum observed, not a tail estimate',
      'requestEcho is the renderer observation of the user message bubble; firstAssistantBubbleFeedback is the assistant bubble/progress feedback; neither is answer delivery',
      'firstAssistantTextMs includes the progress placeholder and is not answer latency',
      'firstAnswerTextMs is a DOM mutation observation after a completed outcome; it does not prove physical display or first paint',
      'firstAnswerRenderFrameMs is recorded after two requestAnimationFrame callbacks when CSS and viewport checks pass; it is a rendering opportunity proxy, not physical display or pixel-presentation proof',
    'terminal observation includes bounded render scheduling and cleanup; provider durations include setup, network and parsing',
    'terminal timing covers every observed terminal outcome, including failure and suspension; a collector timeout without terminal state is counted as missing, not assigned a fabricated latency'] };
}

function candidateIdentity(report, signedAttestation) {
  const value = report?.candidate;
  const platform = value?.platform ?? (typeof report?.platform === 'string' && typeof report?.arch === 'string'
    ? `${report.platform}-${report.arch}` : undefined);
  assert.ok(value && typeof platform === 'string' && typeof signedAttestation === 'boolean' &&
    (value.signed === undefined || value.signed === signedAttestation) &&
    /^[a-f0-9]{64}$/i.test(value.appAsarSha256 ?? '') && /^[a-f0-9]{64}$/i.test(value.sidecarSha256 ?? ''),
  'Run candidate identity is missing or invalid');
  return { platform, signed: signedAttestation,
    appAsarSha256: value.appAsarSha256.toLowerCase(), sidecarSha256: value.sidecarSha256.toLowerCase() };
}

function hostIdentity(report) {
  const host = report?.host;
  assert.ok(typeof report?.platform === 'string' && typeof report?.arch === 'string' &&
    host && typeof host.osRelease === 'string' && typeof host.cpuModel === 'string' &&
    Number.isSafeInteger(host.logicalCores) && host.logicalCores > 0 &&
    Number.isSafeInteger(host.totalMemoryMb) && host.totalMemoryMb > 0, 'Run hardware identity is missing or invalid');
  return { platform: report.platform, arch: report.arch, osRelease: host.osRelease, cpuModel: host.cpuModel,
    logicalCores: host.logicalCores, totalMemoryMb: host.totalMemoryMb };
}

function buildReportForFiles(scenario, files, candidate, readFile) {
  assert.ok(supportedScenarios.has(scenario), 'Unsupported scenario');
  assert.ok(Array.isArray(files) && files.length > 0, 'At least one report file is required');
  assert.ok(candidate && typeof candidate.platform === 'string' && typeof candidate.signed === 'boolean' &&
    /^[a-f0-9]{64}$/i.test(candidate.appAsarSha256) && /^[a-f0-9]{64}$/i.test(candidate.sidecarSha256),
    'Candidate app/sidecar hashes must be SHA-256');
  const expectedCandidate = { platform: candidate.platform, signed: candidate.signed,
    appAsarSha256: candidate.appAsarSha256.toLowerCase(), sidecarSha256: candidate.sidecarSha256.toLowerCase() };
  const entries = files.map(file => ({ file: path.basename(file), bytes: readFile(file) }));
  const reports = entries.map(entry => JSON.parse(entry.bytes.toString('utf8')));
  const expectedHost = hostIdentity(reports[0]);
  const expectedHostJson = JSON.stringify(expectedHost);
  for (const run of reports) {
    assert.deepEqual(candidateIdentity(run, candidate.signed), expectedCandidate, 'Run belongs to a different packaged candidate');
    assert.equal(JSON.stringify(hostIdentity(run)), expectedHostJson, 'Run belongs to a different hardware or OS cohort');
  }
  const report = summarizeReports(entries, scenario);
  report.candidate = expectedCandidate;
  report.hardware = { ...expectedHost,
    fingerprint: crypto.createHash('sha256').update(expectedHostJson).digest('hex') };
  report.excludedPriorRuns = [];
  return report;
}

function buildReport(scenario = 'conversation', readFile = file => fs.readFileSync(path.join(directory, file))) {
  const files = filesByScenario[scenario];
  assert.ok(files, 'Unsupported scenario');
  const report = summarizeReports(files.map(file => ({ file, bytes: readFile(file) })), scenario);
  report.candidate = { platform: 'macOS arm64', signed: false,
    appAsarSha256: 'e69e0342b201aca9f6d277954eb1bd344e6441da489fa0b4e703f466016fee48',
    sidecarSha256: 'f84748c0f5a89cb20b06de0b4777e913606ceb6956d3bf10e8fbd53891aa2127' };
  report.excludedPriorRuns = scenario === 'conversation' ? [1, 2].map(n => {
    const file = `real-openai-conversation-first-text-${n}.json`, bytes = readFile(file);
    return { evidence: file, sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      reason: n === 1 ? 'Generated before firstAnswerTextMs was instrumented' : 'firstAnswerTextMs was null because the renderer evaluation referenced a helper outside its serialized function scope' };
  }) : [];
  return report;
}

if (require.main === module) {
  const outputPath = process.argv[2], scenario = process.argv[3] ?? 'conversation';
  assert.ok(outputPath, 'Usage: node summarize_first_answer_delivery.cjs output.json [conversation|page-read|form|navigation|visual [appAsarSha256 sidecarSha256 signed:true|false report.json ...]]');
  const customFiles = process.argv.slice(4);
  const report = customFiles.length
    ? buildReportForFiles(scenario, customFiles.slice(3), { platform: `${process.platform}-${process.arch}`, signed: customFiles[2] === 'true' ? true : customFiles[2] === 'false' ? false : undefined,
      appAsarSha256: customFiles[0], sidecarSha256: customFiles[1] }, file => fs.readFileSync(path.resolve(file)))
    : buildReport(scenario);
  fs.writeFileSync(path.resolve(outputPath), `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
}
module.exports = { distribution, summarizeProviderMetrics, summarizeProviderRunContext, projectTaskFailureDiagnostics, summarizeReports, buildReport, buildReportForFiles };

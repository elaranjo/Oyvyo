/* Per-request timing evidence only. Receipt timestamps use the app collector's
 * clock, while terminalMs uses the chat observer's clock; do not subtract them. */
const fs = require('node:fs');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const purposes = new Set(['intent', 'intent_repair', 'intent_triage', 'history', 'page_answer', 'conversation', 'task_reasoning',
  'task_effect', 'task_completion', 'task_completion_repair', 'task_review_intent', 'task_review', 'task_visual_triage',
  'task_visual_assessment', 'task_visual_reading', 'task_visual_review']);
const outcomes = new Set(['resolved', 'rejected', 'provider_failed', 'cancelled', 'timeout']);
const providers = new Set(['openai', 'anthropic', 'gemini', 'ollama']);
const endpointClasses = new Set(['fixed_remote', 'loopback', 'configured', 'none']);
const processingClasses = new Set(['local', 'remote', 'unverified']);
const platforms = new Set(['darwin', 'linux', 'win32']);
const architectures = new Set(['arm64', 'x64']);

function fingerprint(value) {
  if (typeof value !== 'string' || !value || value.length > 128) return null;
  return crypto.createHash('sha256').update(value).digest('hex');
}

function summarize(report) {
  const entries = report.sidecarRequestMetrics?.entries;
  assert.ok(Array.isArray(entries), 'Request metrics unavailable');
  const requests = entries.filter(entry => entry.category === 'provider' || entry.category === 'planning').map(entry => {
    assert.ok(Number.isFinite(entry.durationMs) && entry.durationMs >= 0, 'Invalid request duration');
    assert.ok(Number.isSafeInteger(entry.requestSequence) && entry.requestSequence > 0, 'Invalid request sequence');
    if (entry.cancelAckMs !== undefined) assert.ok(Number.isFinite(entry.cancelAckMs) && entry.cancelAckMs >= 0, 'Invalid cancellation acknowledgment duration');
    return { sequence: entry.requestSequence, category: entry.category,
      purpose: purposes.has(entry.purpose) ? entry.purpose : null,
      provider: providers.has(entry.provider) ? entry.provider : null,
      processing: processingClasses.has(entry.processing) ? entry.processing : null,
      endpointClass: endpointClasses.has(entry.endpointClass) ? entry.endpointClass : null,
      ...(entry.endpointFingerprint && /^[a-f\d]{64}$/i.test(entry.endpointFingerprint) ? { endpointFingerprint: entry.endpointFingerprint.toLowerCase() } : {}),
      modelFingerprint: fingerprint(entry.model),
      durationMs: entry.durationMs, ...(entry.cancelAckMs === undefined ? {} : { cancelAckMs: entry.cancelAckMs }),
      outcome: outcomes.has(entry.outcome) ? entry.outcome : null };
  });
  assert.equal(new Set(requests.map(item => item.sequence)).size, requests.length, 'Duplicate request sequence');
  const terminal = report.realProviderChat;
  if (terminal) assert.ok(Number.isFinite(terminal.terminalMs) && terminal.terminalMs >= 0, 'Invalid terminal bound');
  const observed = terminal?.outcome ?? report.lastObservedChat?.terminalOutcome;
  const outcome = ['completed', 'failed', 'suspended', 'cancelled', 'awaiting_clarification', 'delivery_pending'].includes(observed) ? observed : 'not_observed';
  return { target: { platform: platforms.has(report.platform) ? report.platform : null,
      architecture: architectures.has(report.arch) ? report.arch : null },
    outcome,
    terminalObservationUpperBoundMs: terminal?.terminalMs ?? null,
    metricsCappedAt: report.sidecarRequestMetrics.cappedAt ?? null,
    requests, scope: 'App-process request durations include queue and transport; request and chat clocks are not aligned. Calls can overlap or belong to other app activity. Do not sum as task time or infer a critical path.' };
}
if (require.main === module) {
  const input = process.argv[2], output = process.argv[3];
  assert.ok(input && output, 'Usage: node summarize_delivery_request_costs.cjs report.json analysis.json');
  const bytes = fs.readFileSync(input), result = summarize(JSON.parse(bytes));
  fs.writeFileSync(output, JSON.stringify({ schemaVersion: 1, inputSha256: crypto.createHash('sha256').update(bytes).digest('hex'), ...result }, null, 2) + '\n', { flag: 'wx' });
}
module.exports = { summarize };

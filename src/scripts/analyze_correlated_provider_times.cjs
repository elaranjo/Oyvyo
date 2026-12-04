/* Correlate opt-in, content-free IPC and transport durations from selected runs. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const directory = path.resolve('docs/evidence/complete-agent-architecture/boot-external-models-20261128');
const files = [2, 3, 4].map(n => `real-openai-navigation-https-${n}.json`);
const PLANNING_PHASES = new Set(['local_planning', 'external_planning', 'local_assistance_review', 'external_assistance_review']);

function correlate(report) {
  const metrics = report.sidecarRequestMetrics;
  assert.ok(metrics && Array.isArray(metrics.entries) && Array.isArray(metrics.transport), 'missing metrics');
  const byId = new Map();
  for (const entry of metrics.entries) {
    if (!Number.isSafeInteger(entry.requestSequence)) continue;
    const records = byId.get(entry.requestSequence) ?? [];
    records.push(entry); byId.set(entry.requestSequence, records);
  }
  const counts = new Map();
  const transportsById = new Map();
  for (const transport of metrics.transport) {
    if (Number.isSafeInteger(transport.requestSequence)) {
      counts.set(transport.requestSequence, (counts.get(transport.requestSequence) ?? 0) + 1);
      const records = transportsById.get(transport.requestSequence) ?? [];
      records.push(transport);
      transportsById.set(transport.requestSequence, records);
    }
  }
  const matched = [], excluded = [], aggregated = [];
  for (const [sequence, entries] of byId) {
    const records = transportsById.get(sequence) ?? [];
    if (entries.length !== 1 || records.length < 2) continue;
    const entry = entries[0];
    const validEntry = Number.isSafeInteger(sequence) &&
      (entry.category === 'provider' || entry.category === 'planning') &&
      ['resolved', 'rejected'].includes(entry.outcome) &&
      Number.isFinite(entry.durationMs) && entry.durationMs >= 0;
    const validRecords = records.every(record =>
      ['ok', 'error', 'format_rejected', 'http_error', 'timeout', 'cancelled', 'other'].includes(record.outcome) &&
      Number.isFinite(record.durationMs) && record.durationMs >= 0);
    if (!validEntry || !validRecords) continue;
    const transportDurationSumMs = records.reduce((sum, record) => sum + record.durationMs, 0);
    const phaseDurationSumsMs = {};
    let unclassifiedTransportCount = 0;
    for (const record of records) {
      if (!PLANNING_PHASES.has(record.planningPhase)) { unclassifiedTransportCount += 1; continue; }
      phaseDurationSumsMs[record.planningPhase] = (phaseDurationSumsMs[record.planningPhase] ?? 0) + record.durationMs;
    }
    aggregated.push({ requestSequence: sequence, category: entry.category, purpose: entry.purpose ?? null,
      requestOutcome: entry.outcome, requestMs: entry.durationMs, transportCount: records.length,
      transportDurationSumMs, longestTransportMs: Math.max(...records.map(record => record.durationMs)),
      outcomes: records.map(record => record.outcome), phaseDurationSumsMs, unclassifiedTransportCount,
      durationSumExceedsRequest: transportDurationSumMs > entry.durationMs });
  }
  for (const transport of metrics.transport) {
    const sequence = transport.requestSequence;
    const entries = byId.get(sequence) ?? [];
    const valid = Number.isSafeInteger(sequence) && counts.get(sequence) === 1 && entries.length === 1 &&
      transport.outcome === 'ok' && entries[0].outcome === 'resolved' &&
      Number.isFinite(transport.durationMs) && transport.durationMs >= 0 &&
      Number.isFinite(entries[0].durationMs) && entries[0].durationMs >= transport.durationMs &&
      (entries[0].category === 'provider' || entries[0].category === 'planning');
    if (!valid) { excluded.push({ requestSequence: Number.isSafeInteger(sequence) ? sequence : null, reason: 'unmatched_or_ambiguous' }); continue; }
    const entry = entries[0];
    matched.push({ requestSequence: sequence, category: entry.category, purpose: entry.purpose ?? null,
      transportMs: transport.durationMs, requestMs: entry.durationMs,
      outsideTransportMs: entry.durationMs - transport.durationMs });
  }
  return { transportRecords: metrics.transport.length, matched, aggregated, excluded,
    sumMatchedTransportMs: matched.reduce((sum, entry) => sum + entry.transportMs, 0),
    sumMatchedOutsideTransportMs: matched.reduce((sum, entry) => sum + entry.outsideTransportMs, 0) };
}
function build() {
  return { schemaVersion: 1, scope: 'Selected HTTPS synthetic navigation runs on one macOS candidate with real OpenAI. Request IDs are local to each process. Transport duration includes client setup, network, provider and parsing; outside-transport duration includes queue, IPC, local work and transport millisecond truncation. Totals are sums of durations, not proven non-overlapping wall time. Missing, duplicate, rejected and anomalous records are excluded.',
    runs: files.map(file => {
      const bytes = fs.readFileSync(path.join(directory, file));
      const report = JSON.parse(bytes.toString('utf8'));
      assert.equal(report.realProviderChat?.outcome, 'completed', file);
      return { evidence: file, sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
        deliveryMs: report.realProviderChat.terminalMs, ...correlate(report) };
    }) };
}
if (require.main === module) {
  const output = `${JSON.stringify(build(), null, 2)}\n`;
  if (process.argv[2]) fs.writeFileSync(path.resolve(process.argv[2]), output, { flag: 'wx' });
  else process.stdout.write(output);
}
module.exports = { correlate };

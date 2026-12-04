/* Correlate queue observations without treating late dequeues as request time. */
const assert = require('node:assert/strict');

function analyze(requests, queue) {
  assert.ok(Array.isArray(requests) && Array.isArray(queue), 'missing queue metrics');
  const validId = id => Number.isSafeInteger(id) && id >= 0 && id <= 999999999999;
  const index = rows => {
    const result = new Map();
    for (const row of rows) if (validId(row?.requestSequence)) {
      const list = result.get(row.requestSequence) ?? [];
      list.push(row); result.set(row.requestSequence, list);
    }
    return result;
  };
  const requestsById = index(requests), queueById = new Map();
  const excluded = [];
  for (const row of queue) {
    const id = row?.requestSequence;
    if (!validId(id)) {
      excluded.push({ requestSequence: null, reason: 'invalid_or_ambiguous' });
      continue;
    }
    const stages = queueById.get(id) ?? new Map();
    const stage = row.stage ?? 'inbox';
    const records = stages.get(stage) ?? [];
    records.push(row);
    stages.set(stage, records);
    queueById.set(id, stages);
  }
  const matched = [];
  for (const [id, stages] of queueById) {
    const candidates = requestsById.get(id) ?? [];
    const cancelAckValid = candidates.length === 1 && (candidates[0].cancelAckMs === undefined ||
      Number.isFinite(candidates[0].cancelAckMs) && candidates[0].cancelAckMs >= 0);
    const queueStages = [...stages.entries()].map(([stage, rows]) => ({ stage, rows }));
    const stageRecords = queueStages.flatMap(({ stage, rows }) => rows.map(row => ({ stage, row })));
    const stagesValid = queueStages.length > 0 && queueStages.every(({ stage, rows }) =>
      ['inbox', 'provider_worker'].includes(stage) && rows.length === 1);
    const durationsValid = stageRecords.every(({ row }) => Number.isFinite(row.durationMs) &&
      row.durationMs >= 0 && row.durationMs <= 900000);
    const valid = stagesValid && durationsValid && candidates.length === 1 && cancelAckValid &&
      Number.isFinite(candidates[0].durationMs) && candidates[0].durationMs >= 0 &&
      ['resolved', 'rejected'].includes(candidates[0].outcome);
    if (!valid) {
      for (const _record of stageRecords) excluded.push({ requestSequence: id, reason: 'invalid_or_ambiguous' });
      continue;
    }
    const request = candidates[0];
    const orderedStages = stageRecords
      .sort((a, b) => a.stage.localeCompare(b.stage))
      .map(({ stage, row }) => ({ stage, durationMs: row.durationMs }));
    const queueMs = orderedStages.reduce((total, stage) => total + stage.durationMs, 0);
    // Queue time starts after the request timer; Rust truncates to whole ms.
    // The clocks have no shared absolute timestamps, so the converse is unknown.
    const dequeueAfterSettlement = queueMs > request.durationMs + 1;
    matched.push({ requestSequence: id, requestOutcome: request.outcome,
      requestMs: request.durationMs, queueMs, queueStages: orderedStages,
      ...(request.cancelAckMs === undefined ? {} : { cancelAckMs: request.cancelAckMs }),
      timing: dequeueAfterSettlement ? 'dequeue_after_settlement' : 'ordering_unknown' });
  }
  return { queueRecords: queue.length, matched, excluded };
}

module.exports = { analyze };

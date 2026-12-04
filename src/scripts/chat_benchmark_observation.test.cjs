const test = require('node:test');
const assert = require('node:assert/strict');
const { beginChatMeasurement, chatBenchmarkObservation, settledChatDelivery, assistantBodyText, assistantAnswerText, renderedFrameCandidate, renderOpportunityEvidence, syntheticIntentAssessment } = require('./chat_benchmark_observation.cjs');

test('starts the clock once at the request submission event', () => {
  const measurement = { start: null };
  assert.equal(beginChatMeasurement(measurement, 125), true);
  assert.equal(beginChatMeasurement(measurement, 200), false);
  assert.equal(measurement.start, 125);
  assert.equal(beginChatMeasurement({ start: null }, Number.NaN), false);
});

test('records an unfinished observation without inventing a terminal time', () => {
  const result = chatBenchmarkObservation({ start: 100, userEcho: 125, assistantFeedback: 130, firstAssistantText: 150, firstAnswerText: 850, firstAnswerRenderFrame: 875, deliveryPending: 300, terminal: null }, 1100, 'delivery_pending');
  assert.deepEqual(result, { observedAfterMs: 1000, userEchoMs: 25, assistantFeedbackMs: 30, firstAssistantTextMs: 50, firstAnswerTextMs: 750, firstAnswerRenderFrameMs: 775, deliveryPendingMs: 200,
    terminalMs: null, observedOutcome: 'delivery_pending', terminalOutcome: null });
});

test('synthetic intent includes optional fields only when requested by the schema', () => {
  const base = syntheticIntentAssessment('Olá', 'conversation', null);
  assert.deepEqual(Object.keys(base), ['schema_version', 'objective', 'deliveries', 'required_context', 'clarification']);
  const extended = syntheticIntentAssessment('Leia', 'page-read', { properties: { first_search: {}, reading_scope: {}, reading_source_ids: {}, opening_source_id: {}, continues_pending_request: {} } });
  assert.deepEqual(extended.deliveries, ['read_current_page']);
  assert.deepEqual(extended.required_context, ['current_page']);
  assert.equal(extended.first_search, null);
  assert.equal(extended.reading_scope, 'selected_information');
  assert.deepEqual(extended.reading_source_ids, []);
  assert.equal(extended.opening_source_id, null);
  assert.equal(extended.continues_pending_request, false);
});

test('distinguishes a terminal event from the last visible state and rejects invalid times', () => {
  const result = chatBenchmarkObservation({ start: 100, userEcho: 90, assistantFeedback: 150, terminal: 500, outcome: 'suspended' }, 600, null);
  assert.equal(result.userEchoMs, null);
  assert.equal(result.terminalMs, 400);
  assert.equal(result.terminalOutcome, 'suspended');
  assert.equal(result.observedOutcome, null);
  assert.equal(chatBenchmarkObservation({ start: 100 }, 99, null), null);
  assert.equal(chatBenchmarkObservation(null, 100, null), null);
});


test('rejects provisional terminal labels until the current task is idle and rendered', () => {
  assert.equal(settledChatDelivery({ busy: true }, true, 'suspended', true), false);
  assert.equal(settledChatDelivery({ busy: true }, true, 'suspended', false), false);
  assert.equal(settledChatDelivery({ busy: false }, true, 'suspended', true), false);
  assert.equal(settledChatDelivery({ busy: false }, false, 'suspended', false), false);
  assert.equal(settledChatDelivery({ busy: false, error: 'UNAUTHORIZED_CONTEXT' }, true, 'suspended', false), false);
  assert.equal(settledChatDelivery({ busy: false }, true, 'delivery_pending', false), false);
  assert.equal(settledChatDelivery({ busy: false }, true, 'suspended', false), true);
  assert.equal(settledChatDelivery({ busy: false }, true, 'completed', false), true);
});

test('measures rendered assistant text after excluding the task outcome badge', () => {
  assert.equal(assistantBodyText('', ''), '');
  assert.equal(assistantBodyText('completed', 'completed'), '');
  assert.equal(assistantBodyText('completed\nA resposta é 12.', 'completed'), 'A resposta é 12.');
  assert.equal(assistantBodyText('A resposta é 12.', ''), 'A resposta é 12.');
  assert.equal(assistantBodyText(null, ''), '');
});

test('accepts only an intersecting, CSS-visible rendered answer frame', () => {
  const base = { connected: true, documentVisible: true, display: 'block', visibility: 'visible', opacity: '1',
    rect: { left: 10, top: 20, right: 110, bottom: 60, width: 100, height: 40 }, viewport: { width: 800, height: 600 } };
  assert.equal(renderedFrameCandidate(base), true);
  assert.equal(renderedFrameCandidate({ ...base, documentVisible: false }), false);
  assert.equal(renderedFrameCandidate({ ...base, visibility: 'hidden' }), false);
  assert.equal(renderedFrameCandidate({ ...base, opacity: '0' }), false);
  assert.equal(renderedFrameCandidate({ ...base, rect: { ...base.rect, top: 700, bottom: 740 } }), false);
  assert.equal(renderedFrameCandidate({ ...base, rect: { ...base.rect, width: 0 } }), false);
  assert.equal(renderedFrameCandidate({ ...base, clipRect: { left: 0, top: 0, right: 100, bottom: 50 } }), true);
  assert.equal(renderedFrameCandidate({ ...base, clipRect: { left: 0, top: 0, right: 100, bottom: 10 } }), false);
});

test('counts answer text only after a completed or delivery-pending outcome', () => {
  assert.equal(assistantAnswerText('Analisando a página…', '', undefined), '');
  assert.equal(assistantAnswerText('A tarefa foi suspensa.', 'suspended', 'suspended'), '');
  assert.equal(assistantAnswerText('completed\nA resposta é 12.', 'completed', 'completed'), 'A resposta é 12.');
  assert.equal(assistantAnswerText('delivery_pending\nA resposta é 12.', 'delivery_pending', 'delivery_pending'), 'A resposta é 12.');
});

test('keeps render-opportunity eligibility separate from completed DOM delivery', () => {
  assert.deepEqual(renderOpportunityEvidence({ firstAnswerTextMs: 100, firstAnswerRenderFrameMs: 125 }), { eligible: true, reason: 'observed' });
  assert.deepEqual(renderOpportunityEvidence({ firstAnswerTextMs: 100, firstAnswerRenderFrameMs: null,
    firstAnswerRenderFrameCheck: { documentVisible: false } }), { eligible: false, reason: 'document_hidden' });
  assert.deepEqual(renderOpportunityEvidence({ firstAnswerTextMs: 100, firstAnswerRenderFrameMs: null }),
    { eligible: false, reason: 'render_opportunity_not_observed' });
  assert.deepEqual(renderOpportunityEvidence({ firstAnswerTextMs: null, firstAnswerRenderFrameMs: null }),
    { eligible: false, reason: 'answer_dom_not_observed' });
});

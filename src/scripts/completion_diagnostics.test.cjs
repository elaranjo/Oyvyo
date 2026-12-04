const test = require('node:test');
const assert = require('node:assert/strict');
const { selectCompletionDiagnostics, selectRecoveryDiagnostics, selectTaskFailureDiagnostics, selectPlanningActivity, shouldCollectCompletionDiagnostics, selectVisualEvidenceTriage, selectVisualEvidenceWithheld, selectVisualFrameCaptures, selectVisualProviderAssessments, selectVisualFrameReleases } = require('./completion_diagnostics.cjs');
test('automatically collects closed diagnostics for chat smokes that write reports', () => {
  assert.equal(shouldCollectCompletionDiagnostics({ explicitlyEnabled: false, reportPath: '/tmp/report.json', chatScenario: 'action-toggle' }), true);
  assert.equal(shouldCollectCompletionDiagnostics({ explicitlyEnabled: false, reportPath: undefined, chatScenario: 'action-toggle' }), false);
  assert.equal(shouldCollectCompletionDiagnostics({ explicitlyEnabled: false, reportPath: '/tmp/report.json', chatScenario: undefined }), false);
  assert.equal(shouldCollectCompletionDiagnostics({ explicitlyEnabled: true, reportPath: undefined, chatScenario: undefined }), true);
});
test('projects task failure phase, planning substage and closed cause without raw error data', () => {
  assert.deepEqual(selectTaskFailureDiagnostics([
    {event:'agent-task-failed',phase:'planning',stage:'planning_response',reasonCode:'provider_timeout',error:'PRIVATE',prompt:'PRIVATE',page:'PRIVATE',timestamp:'2026-12-01T12:00:00.000Z'},
    {event:'agent-task-failed',phase:'PRIVATE',stage:'PRIVATE',reasonCode:'PRIVATE',error:'PRIVATE'},
    {event:'agent-task-failed',phase:'execution',stage:'planning_response',reasonCode:'PRIVATE'},
    {event:'other',phase:'planning',reasonCode:'provider_timeout'}
  ]), [{phase:'planning',stage:'planning_response',reasonCode:'provider_timeout',timestamp:'2026-12-01T12:00:00.000Z'}]);
});
test('preserves closed independent-review failure categories without response contents', () => {
  const codes=['completion_review_intent_mismatch','completion_review_invalid','completion_review_provider_failure'];
  const rows=codes.map(reasonCode=>({event:'verification-error',phase:'completion',stage:'completion_independent_review',reasonCode,response:'PRIVATE_MODEL_TEXT'}));
  assert.deepEqual(selectCompletionDiagnostics(rows),codes.map(reasonCode=>({event:'verification-error',stage:'completion_independent_review',reasonCode})));
});
test('projects independent review phase outcome and latency without answer or evidence', () => {
  assert.deepEqual(selectCompletionDiagnostics([
    {event:'completion-review-step',phase:'completion',generation:2,stage:'completion_review_intent',outcome:'resolved',latencyMs:1100,prompt:'PRIVATE'},
    {event:'completion-review-step',phase:'completion',generation:2,stage:'completion_review_evidence',outcome:'uncertain',reasonCode:'completion_review_uncertain',latencyMs:142000,answer:'PRIVATE',evidence:'PRIVATE'},
    {event:'completion-review-step',phase:'completion',stage:'PRIVATE',outcome:'PRIVATE',latencyMs:900000},
  ]), [
    {event:'completion-review-step',generation:2,stage:'completion_review_intent',outcome:'resolved',latencyMs:1100},
    {event:'completion-review-step',generation:2,stage:'completion_review_evidence',outcome:'uncertain',latencyMs:142000,reasonCode:'completion_review_uncertain'},
    {event:'completion-review-step'},
  ]);
});
test('projects only closed answer-repair diagnostics', () => {
  assert.deepEqual(selectCompletionDiagnostics([
    {event:'completion-answer-repair',phase:'completion',generation:4,outcome:'resolved',attempt:1,latencyMs:850,reasonCode:'goal_assessment_accepted',answer:'PRIVATE',evidence:'PRIVATE'},
    {event:'completion-answer-repair',phase:'completion',generation:4,outcome:'PRIVATE',attempt:9,latencyMs:999999,reasonCode:'PRIVATE',answer:'PRIVATE'},
  ]), [{event:'completion-answer-repair',generation:4,outcome:'resolved',attempt:1,latencyMs:850,reasonCode:'goal_assessment_accepted'}]);
});
test('projects only closed intent labels when completion reviewers disagree', () => {
  assert.deepEqual(selectCompletionDiagnostics([{event:'completion-review-step',phase:'completion',stage:'completion_review_evidence',
    outcome:'failed',reasonCode:'completion_review_intent_mismatch',attempt:1,expectedIntent:'status_report',reviewedIntent:'obtain_or_change',
    objective:'PRIVATE',response:'PRIVATE'}]), [{event:'completion-review-step',stage:'completion_review_evidence',outcome:'failed',
    attempt:1,expectedIntent:'status_report',reviewedIntent:'obtain_or_change',reasonCode:'completion_review_intent_mismatch'}]);
});
test('projects closed evidence verdict metadata without claims or model text', () => {
  assert.deepEqual(selectCompletionDiagnostics([{event:'completion-review-step',phase:'completion',stage:'completion_review_evidence',
    outcome:'uncertain',reasonCode:'completion_review_uncertain',reviewedIntent:'status_report',observedDelivery:'present',answerAccurate:true,
    supportedClaims:1,contradictedClaims:0,uncertainClaims:0,explanation:'PRIVATE',claims:['PRIVATE']}]), [{event:'completion-review-step',
    stage:'completion_review_evidence',outcome:'uncertain',reasonCode:'completion_review_uncertain',reviewedIntent:'status_report',
    observedDelivery:'present',answerAccurate:true,supportedClaims:1,contradictedClaims:0,uncertainClaims:0}]);
});
test('retains the extractive mismatch category without the model answer', () => {
  for (const reason of ['source_binding_answer_not_extract','source_binding_presentation_normalized','extractive_missing_sentence','extractive_order_or_repetition','extractive_gap','extractive_diagnostic_unavailable']) {
    assert.deepEqual(selectCompletionDiagnostics([{event:'completion-source-binding',phase:'completion',reason,answer:'PRIVATE',text:'PRIVATE_SOURCE'}]),
      [{event:'completion-source-binding',reason}]);
  }
});
test('retains closed completion invalidation cause and stage without page or free text', () => {
  assert.deepEqual(selectCompletionDiagnostics([{event:'completion-assessment-invalidated',phase:'completion',generation:2,
    reason:'assessment_content_changed',trigger:'assessment_after_response',text:'PRIVATE_PAGE'},
  {event:'completion-assessment-invalidated',phase:'completion',reason:'PRIVATE_REASON',trigger:'PRIVATE_STAGE'}]), [
    {event:'completion-assessment-invalidated',generation:2,trigger:'assessment_after_response',reason:'assessment_content_changed'},
    {event:'completion-assessment-invalidated'}]);
});
test('projects bounded completion status and confidence category without field values', () => {
  assert.deepEqual(selectCompletionDiagnostics([{event:'completion-decision-diagnostic',phase:'completion',generation:2,
    decision:'complete',reason:'confidence_below_threshold',total:2,field:'PRIVATE',response:'PRIVATE'},
    {event:'completion-decision-diagnostic',phase:'completion',decision:'PRIVATE',total:13,reason:'PRIVATE'}]), [
    {event:'completion-decision-diagnostic',generation:2,decision:'complete',total:2,reason:'confidence_below_threshold'},
    {event:'completion-decision-diagnostic'}]);
});
test('retains closed visual capability evidence without model or page data', () => {
  assert.deepEqual(selectCompletionDiagnostics([
    {event:'model-capability-checked',generation:1,reason:'probe_output_incompatible',model:'PRIVATE',url:'PRIVATE'},
    {event:'model-capability-checked',generation:2,reason:'three_synthetic_visual_reasoning_probes',status:'ready',source:'remote',cacheHit:false,latencyMs:18342,
      model:'PRIVATE',url:'PRIVATE',response:'PRIVATE'},
    {event:'model-capability-checked',reason:'PRIVATE',status:'PRIVATE',source:'PRIVATE',cacheHit:'PRIVATE',latencyMs:-1}
  ]), [
    {event:'model-capability-checked',generation:1,reason:'probe_output_incompatible'},
    {event:'model-capability-checked',generation:2,reason:'three_synthetic_visual_reasoning_probes',status:'ready',source:'remote',cacheHit:false,latencyMs:18342},
    {event:'model-capability-checked'}
  ]);
});
test('selects closed completion metadata and removes private or unknown text', () => {
  const rows = [{ event: 'goal-assessment-retry', phase: 'completion', generation: 2,
    reason: 'external_assessment_unavailable', prompt: 'PRIVATE', timestamp: '2026-11-28T12:00:00.000Z' },
  { event: 'verification-error', phase: 'completion', stage: 'PRIVATE', reasonCode: 'PRIVATE' },
  { event: 'PRIVATE', phase: 'completion', prompt: 'PRIVATE' }];
  assert.deepEqual(selectCompletionDiagnostics(rows), [
    { event: 'goal-assessment-retry', timestamp: '2026-11-28T12:00:00.000Z', generation: 2, reason: 'external_assessment_unavailable' },
    { event: 'verification-error' }]);
});
test('projects the Rust completion decision needed to distinguish acceptance from delivery', () => {
  assert.deepEqual(selectCompletionDiagnostics([
    { event: 'rust-task-completion-assessed', decision: 'complete', status: 'complete', completed: true,
      assessor: 'external_reasoning', reason: 'goal_assessment_accepted', answer: 'PRIVATE', page: 'PRIVATE' },
    { event: 'rust-task-completion-assessed', decision: 'PRIVATE', status: 'PRIVATE', completed: 'yes',
      assessor: 'PRIVATE', reason: 'PRIVATE', answer: 'PRIVATE' },
  ]), [{ event: 'rust-task-completion-assessed', decision: 'complete', status: 'complete', completed: true,
    assessor: 'external_reasoning', reason: 'goal_assessment_accepted' }]);
});
test('selects the closed visual completion escalation gate without private fields', () => {
  assert.deepEqual(selectCompletionDiagnostics([
    { event: 'visual-completion-escalation-gate', phase: 'completion', generation: 4, decision: 'consent_unavailable', objective: 'PRIVATE' },
    { event: 'visual-completion-escalation-gate', phase: 'completion', decision: 'PRIVATE', response: 'PRIVATE' },
  ]), [{ event: 'visual-completion-escalation-gate', generation: 4, decision: 'consent_unavailable' }]);
});
test('retains only the closed projected-field mismatch label', () => {
  const events = selectCompletionDiagnostics([{ event: 'verification-error', phase: 'completion',
    reasonCode: 'completion_quote_unmatched', reason: 'completion_quote_field_projection', quote: 'PRIVATE_FIELD' }]);
  assert.deepEqual(events, [{ event: 'verification-error', reasonCode: 'completion_quote_unmatched', reason: 'completion_quote_field_projection' }]);
});
test('keeps a bounded count and discards references from schema diagnostics', () => {
  const events = selectCompletionDiagnostics([{ event: 'completion-schema-context', phase: 'completion',
    generation: 1, total: 2, references: ['PRIVATE_REFERENCE'] }]);
  assert.deepEqual(events, [{ event: 'completion-schema-context', generation: 1, total: 2 }]);
});
test('keeps only the closed reread comparison, not evidence or its digest', () => {
  assert.deepEqual(selectCompletionDiagnostics([{ event: 'agent-additional-evidence-read-comparison', phase: 'completion',
    reason: 'read_projection_unchanged', text: 'PRIVATE', digest: 'PRIVATE' }]),
  [{ event: 'agent-additional-evidence-read-comparison', reason: 'read_projection_unchanged' }]);
});
test('keeps source binding category without retaining page URL', () => {
  assert.deepEqual(selectCompletionDiagnostics([{event:'completion-source-binding',phase:'completion',
    reason:'source_binding_arrival_missing',url:'https://private.test/'}]),
    [{event:'completion-source-binding',reason:'source_binding_arrival_missing'}]);
});
test('keeps closed intent categories while dropping objective and invalid arrays', () => {
  assert.deepEqual(selectCompletionDiagnostics([{event:'chat-intent-assessment',deliveries:['open_source','read_current_page'],
    requiredContext:['current_page'],needsClarification:false,objective:'PRIVATE'},
    {event:'chat-intent-assessment',deliveries:['PRIVATE'],requiredContext:['PRIVATE']}]), [
    {event:'chat-intent-assessment',deliveries:['open_source','read_current_page'],requiredContext:['current_page'],needsClarification:false},
    {event:'chat-intent-assessment'}]);
});
test('retains only closed recovery events and bounded controller timestamps', () => {
  const row = { event: 'rust-recovery-decision', decision: 'reject', reason: 'unproven_human_dependency',
    diagnosticSequence: 3, controllerTimestampMs: 1795926949409, prompt: 'PRIVATE', text: 'PRIVATE' };
  assert.deepEqual(selectRecoveryDiagnostics([row, { ...row, reason: 'PRIVATE' }, { ...row, diagnosticSequence: 33 },
    { ...row, controllerTimestampMs: -1 }, { ...row, decision: 'PRIVATE' }]),
    [{ decision: 'reject', reason: 'unproven_human_dependency', sequence: 3, controllerTimestampMs: 1795926949409 }]);
});
test('selects only valid sampled planning phases without private data', () => {
  const row = { event: 'planning-activity-observed', phase: 'external_assistance_review', generation: 2,
    timestamp: '2026-11-29T04:36:10.555Z', prompt: 'PRIVATE', taskId: 'PRIVATE' };
  assert.deepEqual(selectPlanningActivity([row, { ...row, phase: 'PRIVATE' }, { ...row, generation: -1 },
    { ...row, timestamp: 'PRIVATE' }]), [{ phase: 'external_assistance_review', generation: 2, timestamp: row.timestamp }]);
});
test('selects closed visual evidence triage outcomes without provider or page content', () => {
  assert.deepEqual(selectVisualEvidenceTriage([
    { event: 'visual-evidence-triage', phase: 'effect', decision: 'pixels_needed', reason: 'applied', latencyMs: 22,
      generation: 3, timestamp: '2026-11-30T01:02:03.004Z', prompt: 'PRIVATE', response: 'PRIVATE', image: 'PRIVATE' },
    { event: 'visual-evidence-triage', phase: 'completion', decision: 'invalid', reason: 'invalid_response', latencyMs: 8 },
    { event: 'visual-evidence-triage', phase: 'effect', decision: 'pixels_needed', reason: 'PRIVATE_REASON', latencyMs: 22 },
    { event: 'visual-evidence-triage', phase: 'PRIVATE_PHASE', decision: 'uncertain', reason: 'applied', latencyMs: 5 },
    { event: 'visual-evidence-triage', phase: 'effect', decision: 'uncertain', reason: 'applied', latencyMs: 300001 },
  ]), [
    { phase: 'effect', decision: 'pixels_needed', reason: 'applied', latencyMs: 22, generation: 3, timestamp: '2026-11-30T01:02:03.004Z' },
    { phase: 'completion', decision: 'invalid', reason: 'invalid_response', latencyMs: 8 },
  ]);
});

test('selects screenshot withholding reasons without private payloads', () => {
  assert.deepEqual(selectVisualEvidenceWithheld([
    { event: 'visual-evidence-withheld', phase: 'effect', reason: 'consent_unavailable', generation: 3,
      timestamp: '2026-12-02T12:00:00.000Z', url: 'PRIVATE', pageText: 'PRIVATE' },
    { event: 'visual-evidence-withheld', phase: 'completion', reason: 'sensitive_observed_content' },
    { event: 'visual-evidence-withheld', phase: 'effect', reason: 'PRIVATE_REASON' },
    { event: 'visual-evidence-withheld', phase: 'PRIVATE', reason: 'capability_unavailable' },
    { event: 'visual-evidence-withheld', phase: 'effect', reason: 'model_unavailable', generation: -1 },
  ]), [
    { phase: 'effect', reason: 'consent_unavailable', generation: 3, timestamp: '2026-12-02T12:00:00.000Z' },
    { phase: 'completion', reason: 'sensitive_observed_content' },
  ]);
});

test('selects correlated visual frame metadata without image or page content', () => {
  assert.deepEqual(selectVisualFrameCaptures([
    { event: 'visual-frame-capture', phase: 'effect', generation: 3, captureSequence: 1,
      outcome: 'captured', latencyMs: 22, base64Bytes: 8192, timestamp: '2026-11-30T01:02:03.004Z',
      captureId: '0123456789abcdef0123456789abcdef', image: 'PRIVATE_IMAGE', pageText: 'PRIVATE_PAGE', url: 'https://private.test/' },
    { event: 'visual-frame-capture', phase: 'completion', generation: 4, captureSequence: 2,
      captureRole: 'local_freshness_check', outcome: 'captured', latencyMs: 7, base64Bytes: 4096, response: 'PRIVATE' },
    { event: 'visual-frame-capture', phase: 'effect', generation: 3, captureSequence: 0,
      outcome: 'captured', latencyMs: 22 },
    { event: 'visual-frame-capture', phase: 'effect', generation: 3, captureSequence: 3,
      outcome: 'PRIVATE_OUTCOME', latencyMs: 22 },
    { event: 'visual-frame-capture', phase: 'completion', generation: 4, captureSequence: 4,
      captureRole: 'PRIVATE_ROLE', outcome: 'captured', latencyMs: 3 },
    { event: 'visual-frame-capture', phase: 'completion', generation: 4, captureSequence: 5,
      captureReason: 'page_changed_during_capture', outcome: 'stale', latencyMs: 44 },
    { event: 'visual-frame-capture', phase: 'completion', generation: 4, captureSequence: 6,
      captureReason: 'PRIVATE_PAGE_CONTENT', outcome: 'stale', latencyMs: 44 },
  ]), [
    { phase: 'effect', generation: 3, captureSequence: 1, captureId: '0123456789abcdef0123456789abcdef', outcome: 'captured', latencyMs: 22,
      base64Bytes: 8192, timestamp: '2026-11-30T01:02:03.004Z' },
    { phase: 'completion', generation: 4, captureSequence: 2, captureRole: 'local_freshness_check', outcome: 'captured', latencyMs: 7, base64Bytes: 4096 },
    { phase: 'completion', generation: 4, captureSequence: 4, outcome: 'captured', latencyMs: 3 },
    { phase: 'completion', generation: 4, captureSequence: 5, captureReason: 'page_changed_during_capture', outcome: 'stale', latencyMs: 44 },
    { phase: 'completion', generation: 4, captureSequence: 6, outcome: 'stale', latencyMs: 44 },
  ]);
});

test('correlates visual provider assessments with accepted capture sequences without payload data', () => {
  assert.deepEqual(selectVisualProviderAssessments([
    { event: 'visual-provider-assessment', phase: 'completion', generation: 4, captureSequence: 2,
      captureId: '0123456789abcdef0123456789abcdef', outcome: 'started', latencyMs: 0, prompt: 'PRIVATE', image: 'PRIVATE' },
    { event: 'visual-provider-assessment', phase: 'completion', generation: 4, captureSequence: 2,
      captureId: '0123456789abcdef0123456789abcdef', requestStage: 'independent_visual_reading', outcome: 'resolved', latencyMs: 10840, response: 'PRIVATE' },
    { event: 'visual-provider-assessment', phase: 'effect', generation: 4, captureSequence: 0,
      outcome: 'failed', latencyMs: 4 },
    { event: 'visual-provider-assessment', phase: 'effect', generation: 4, captureSequence: 3,
      outcome: 'PRIVATE', latencyMs: 4 },
    { event: 'visual-provider-assessment', phase: 'completion', generation: 4, captureSequence: 3,
      requestStage: 'page_content_secret', outcome: 'started', latencyMs: 0 },
  ]), [
    { phase: 'completion', generation: 4, captureSequence: 2, captureId: '0123456789abcdef0123456789abcdef', outcome: 'started', latencyMs: 0 },
    { phase: 'completion', generation: 4, captureSequence: 2, captureId: '0123456789abcdef0123456789abcdef', requestStage: 'independent_visual_reading', outcome: 'resolved', latencyMs: 10840 },
    { phase: 'completion', generation: 4, captureSequence: 3, outcome: 'started', latencyMs: 0 },
  ]);
});

test('selects only correlated visual reference retirement metadata', () => {
  assert.deepEqual(selectVisualFrameReleases([
    { event: 'visual-frame-release', phase: 'effect', generation: 3, captureSequence: 1,
      captureId: '0123456789abcdef0123456789abcdef', captureRole: 'local_freshness_check',
      releasePoint: 'freshness_check_complete', base64Bytes: 4096, retentionMs: 8, image: 'PRIVATE', url: 'https://private.test/' },
    { event: 'visual-frame-release', phase: 'effect', generation: 3, captureSequence: 4,
      captureId: '0123456789abcdef0123456789abcdef', captureRole: 'provider_evidence',
      releasePoint: 'capture_discarded', base64Bytes: 8192, retentionMs: 12 },
    { event: 'visual-frame-release', phase: 'effect', generation: 3, captureSequence: 2,
      captureId: 'bad-id', captureRole: 'local_freshness_check', releasePoint: 'freshness_check_complete', base64Bytes: 1, retentionMs: 2 },
    { event: 'visual-frame-release', phase: 'effect', generation: 3, captureSequence: 3,
      captureId: '0123456789abcdef0123456789abcdef', captureRole: 'PRIVATE', releasePoint: 'freshness_check_complete', base64Bytes: 1, retentionMs: 2 },
  ]), [
    { phase: 'effect', generation: 3, captureSequence: 1, captureId: '0123456789abcdef0123456789abcdef',
      captureRole: 'local_freshness_check', releasePoint: 'freshness_check_complete', base64Bytes: 4096, retentionMs: 8 },
    { phase: 'effect', generation: 3, captureSequence: 4, captureId: '0123456789abcdef0123456789abcdef',
      captureRole: 'provider_evidence', releasePoint: 'capture_discarded', base64Bytes: 8192, retentionMs: 12 }
  ]);
});

import { ASSESSMENT_INVALIDATION_REASONS, ASSESSMENT_INVALIDATION_STAGES } from '../security/assessment_invalidation';
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appendSanitizedDiagnostic, opaqueDiagnosticReference, sanitizeDiagnosticEntry } from '../security/agent_diagnostics';
import { AgentSidecarRejectedError, safeAgentFailure, safeAgentFailureDiagnosticCode, safeProviderRejectionDiagnostics } from '../security/agent_failure';

describe('diagnostic data boundary', () => {
  it('keeps screenshot withholding reasons closed and drops page data', () => {
    const entry = sanitizeDiagnosticEntry({ event: 'visual-evidence-withheld', phase: 'effect', generation: 3,
      reason: 'sensitive_observed_content', url: 'https://private.test/', pageText: 'PRIVATE_PAGE' });
    expect(entry).toEqual({ schemaVersion: 1, event: 'visual-evidence-withheld', phase: 'effect', generation: 3,
      reason: 'sensitive_observed_content' });
    expect(sanitizeDiagnosticEntry({ event: 'visual-evidence-withheld', reason: 'PRIVATE_REASON' })).not.toHaveProperty('reason');
  });
  it('keeps the closed visual capture role while hiding arbitrary values', () => {
    const captureId = 'capture-private';
    const providerFrame = sanitizeDiagnosticEntry({ event: 'visual-frame-capture', phase: 'completion',
      generation: 2, captureSequence: 1, captureId, captureRole: 'provider_evidence', outcome: 'captured',
      captureReason: 'page_changed_during_capture', base64Bytes: 2048, image: 'PRIVATE_PIXELS' });
    expect(providerFrame).toMatchObject({ event: 'visual-frame-capture', phase: 'completion', generation: 2,
      captureSequence: 1, captureRole: 'provider_evidence', outcome: 'captured', captureReason: 'page_changed_during_capture', base64Bytes: 2048 });
    expect(providerFrame.captureId).not.toBe(captureId);
    const localFrame = sanitizeDiagnosticEntry({ event: 'visual-frame-capture', captureRole: 'local_freshness_check' });
    expect(localFrame.captureRole).toBe('local_freshness_check');
    const release = sanitizeDiagnosticEntry({ event: 'visual-frame-release', phase: 'effect', generation: 3, captureSequence: 2,
      captureId: '0123456789abcdef0123456789abcdef', captureRole: 'local_freshness_check', releasePoint: 'freshness_check_complete',
      base64Bytes: 4096, retentionMs: 8, image: 'PRIVATE_IMAGE', url: 'https://private.test/' });
    expect(release).toMatchObject({ event: 'visual-frame-release', phase: 'effect', generation: 3, captureSequence: 2,
      captureRole: 'local_freshness_check', releasePoint: 'freshness_check_complete', base64Bytes: 4096, retentionMs: 8 });
    expect(JSON.stringify(release)).not.toMatch(/PRIVATE|private\.test/);
    const providerRelease = sanitizeDiagnosticEntry({ event: 'visual-frame-release', phase: 'effect', generation: 3,
      captureSequence: 1, captureId, captureRole: 'provider_evidence', releasePoint: 'capture_discarded', base64Bytes: 8192, retentionMs: 12 });
    expect(providerRelease).toMatchObject({ captureRole: 'provider_evidence', releasePoint: 'capture_discarded', base64Bytes: 8192, retentionMs: 12 });
    const recoveryCapture = sanitizeDiagnosticEntry({ event: 'visual-frame-capture', phase: 'recovery', generation: 3,
      captureSequence: 3, captureId, captureRole: 'provider_evidence', outcome: 'captured', latencyMs: 20, base64Bytes: 8192 });
    expect(recoveryCapture).toMatchObject({ phase: 'recovery', captureRole: 'provider_evidence', outcome: 'captured', base64Bytes: 8192 });
    const invalidRole = sanitizeDiagnosticEntry({ event: 'visual-frame-capture', captureRole: 'PRIVATE_ROLE' });
    expect(invalidRole).not.toHaveProperty('captureRole');
    expect(invalidRole.captureRoleId).toMatch(/^[a-f\d]{32}$/);
    const invalidReason = sanitizeDiagnosticEntry({ event: 'visual-frame-capture', captureReason: 'PRIVATE_PAGE_CONTENT' });
    expect(invalidReason).not.toHaveProperty('captureReason');
    expect(invalidReason.captureReasonId).toMatch(/^[a-f\d]{32}$/);
    expect(JSON.stringify([providerFrame, localFrame, invalidRole, invalidReason])).not.toMatch(/PRIVATE_PIXELS|PRIVATE_ROLE|PRIVATE_PAGE_CONTENT|capture-private/);
  });
  it('preserves closed visual request stages and hides unrecognized stage values', () => {
    for (const requestStage of ['primary_assessment', 'independent_visual_reading', 'independent_completion_review']) {
      expect(sanitizeDiagnosticEntry({ event: 'visual-provider-assessment', requestStage }))
        .toMatchObject({ event: 'visual-provider-assessment', requestStage });
    }
    const invalid = sanitizeDiagnosticEntry({ event: 'visual-provider-assessment', requestStage: 'PRIVATE_PAGE_STAGE' });
    expect(invalid).not.toHaveProperty('requestStage');
    expect(invalid.requestStageId).toMatch(/^[a-f\d]{32}$/);
    expect(JSON.stringify(invalid)).not.toContain('PRIVATE_PAGE_STAGE');
  });
  it('preserves only closed live planning phase metadata', () => {
    expect(sanitizeDiagnosticEntry({ event: 'planning-activity-observed', phase: 'external_assistance_review',
      generation: 2, prompt: 'PRIVATE', text: 'PRIVATE' })).toEqual({ schemaVersion: 1,
      event: 'planning-activity-observed', phase: 'external_assistance_review', generation: 2 });
  });
  it('records only bounded completion categories and field count', () => {
    expect(sanitizeDiagnosticEntry({ event: 'completion-decision-diagnostic', phase: 'completion', generation: 2,
      decision: 'complete', reason: 'confidence_below_threshold', total: 2, response: 'PRIVATE', field: 'PRIVATE' }))
      .toEqual({ schemaVersion: 1, event: 'completion-decision-diagnostic', phase: 'completion', generation: 2,
        decision: 'complete', reason: 'confidence_below_threshold', total: 2 });
  });
  it('keeps independent review phase, outcome, timing and closed failure code only', () => {
    expect(sanitizeDiagnosticEntry({ event: 'completion-review-step', phase: 'completion', generation: 2,
      stage: 'completion_review_evidence', outcome: 'uncertain', reasonCode: 'completion_review_uncertain', latencyMs: 1482,
      answer: 'PRIVATE_ANSWER', evidence: 'PRIVATE_PAGE' })).toEqual({ schemaVersion: 1, event: 'completion-review-step',
      phase: 'completion', generation: 2, stage: 'completion_review_evidence', outcome: 'uncertain',
      reasonCode: 'completion_review_uncertain', latencyMs: 1482 });
    const invalid = sanitizeDiagnosticEntry({ event: 'completion-review-step', stage: 'PRIVATE', outcome: 'PRIVATE',
      reasonCode: 'PRIVATE', latencyMs: -1, response: 'PRIVATE' });
    expect(invalid.event).toBe('completion-review-step');
    expect(JSON.stringify(invalid)).not.toContain('PRIVATE');
    expect(invalid).not.toHaveProperty('latencyMs');
  });
  it('records safe completion review failure diagnosis and excludes raw inputs', () => {
    const entry = sanitizeDiagnosticEntry({ event: 'verification-error', phase: 'completion',
      stage: 'completion_independent_review', reasonCode: 'completion_review_invalid_json',
      category: 'invalid_json', service: 'openai', actionOutcome: 'executed', attempts: 2, nextStep: 'suspended',
      prompt: 'PRIVATE_PROMPT', pageText: 'PRIVATE_PAGE', response: 'PRIVATE_PROVIDER_RESPONSE', error: 'PRIVATE_ERROR' });
    expect(entry).toEqual({ schemaVersion: 1, event: 'verification-error', phase: 'completion',
      stage: 'completion_independent_review', reasonCode: 'completion_review_invalid_json', category: 'invalid_json',
      service: 'openai', actionOutcome: 'executed', attempts: 2, nextStep: 'suspended' });
    expect(JSON.stringify(entry)).not.toMatch(/PRIVATE/);
  });
  it('retains only closed intent labels for a review disagreement', () => {
    const value = sanitizeDiagnosticEntry({ event: 'completion-review-step', phase: 'completion',
      stage: 'completion_review_evidence', outcome: 'failed', reasonCode: 'completion_review_intent_mismatch', attempt: 1,
      expectedIntent: 'status_report', reviewedIntent: 'obtain_or_change', observedDelivery: 'present', answerAccurate: true,
      supportedClaims: 1, contradictedClaims: 0, uncertainClaims: 0, objective: 'PRIVATE_OBJECTIVE', response: 'PRIVATE' });
    expect(value).toMatchObject({ expectedIntent: 'status_report', reviewedIntent: 'obtain_or_change', observedDelivery: 'present',
      answerAccurate: true, supportedClaims: 1, contradictedClaims: 0, uncertainClaims: 0, attempt: 1 });
    expect(JSON.stringify(value)).not.toContain('PRIVATE');
    expect(sanitizeDiagnosticEntry({ event: 'completion-review-step', expectedIntent: 'PRIVATE' })).not.toHaveProperty('expectedIntent');
  });
  it('records bounded answer-repair outcome without carrying candidate or page text', () => {
    expect(sanitizeDiagnosticEntry({ event: 'completion-answer-repair', phase: 'completion', generation: 4,
      outcome: 'resolved', attempt: 1, latencyMs: 850, reasonCode: 'goal_assessment_accepted',
      answer: 'PRIVATE_ANSWER', evidence: 'PRIVATE_PAGE' })).toEqual({ schemaVersion: 1,
      event: 'completion-answer-repair', phase: 'completion', generation: 4, outcome: 'resolved', attempt: 1,
      latencyMs: 850, reasonCode: 'goal_assessment_accepted' });
  });
  it.each(['probe_output_incompatible', 'three_synthetic_visual_reasoning_probes', 'authorization_required'])
  ('records closed visual capability evidence without the provider response or image', reason => {
    expect(sanitizeDiagnosticEntry({ event: 'model-capability-checked', generation: 2, reason, status: 'ready', source: 'remote',
      cacheHit: false, latencyMs: 18342,
      response: 'PRIVATE_RESPONSE', image: 'PRIVATE_IMAGE' })).toEqual({ schemaVersion: 1,
      event: 'model-capability-checked', generation: 2, reason, status: 'ready', source: 'remote', cacheHit: false, latencyMs: 18342 });
    const rejected = sanitizeDiagnosticEntry({ event: 'model-capability-checked', reason, status: 'PRIVATE', source: 'PRIVATE',
      cacheHit: 'PRIVATE', latencyMs: -1 });
    expect(JSON.stringify(rejected)).not.toContain('PRIVATE');
    expect(rejected).not.toHaveProperty('latencyMs');
    expect(rejected).not.toHaveProperty('cacheHit');
  });
  it('records only closed bounded intent categories without objective or free text', () => {
    const entry = sanitizeDiagnosticEntry({event:'chat-intent-assessment', deliveries:['open_source','read_current_page'],
      requiredContext:['current_page'],needsClarification:false,objective:'PRIVATE',clarification:'PRIVATE'});
    expect(entry).toEqual({schemaVersion:1,event:'chat-intent-assessment',deliveries:['open_source','read_current_page'],
      requiredContext:['current_page'],needsClarification:false});
    expect(sanitizeDiagnosticEntry({event:'chat-intent-assessment',deliveries:['browser_action','PRIVATE'],requiredContext:['PRIVATE']}))
      .toEqual({schemaVersion:1,event:'chat-intent-assessment'});
    expect(sanitizeDiagnosticEntry({event:'chat-intent-assessment',deliveries:Array(17).fill('browser_action')}))
      .toEqual({schemaVersion:1,event:'chat-intent-assessment'});
  });
  it('records closed observation rejection causes without page or field content', () => {
    const entry = sanitizeDiagnosticEntry({ event: 'agent-observation-rejected', phase: 'observation',
      reason: 'privacy_classification_changed', retryCount: 2, pageText: 'PRIVATE_PAGE', fieldValue: 'PRIVATE_VALUE' });
    expect(entry).toEqual({ schemaVersion: 1, event: 'agent-observation-rejected',
      phase: 'observation', reason: 'privacy_classification_changed', retryCount: 2 });
  });
  it('records bounded observation retries without retaining page or error text', () => {
    expect(sanitizeDiagnosticEntry({ event: 'agent-observation-window', status: 'retrying', reason: 'capture_failed',
      attempt: 3, total: 5, durationMs: 840, pageText: 'PRIVATE_PAGE', error: 'PRIVATE_ERROR' })).toEqual({
      schemaVersion: 1, event: 'agent-observation-window', status: 'retrying', reason: 'capture_failed',
      attempt: 3, total: 5, durationMs: 840
    });
  });
  it('keeps a closed source-binding category without URL or page text', () => {
    expect(sanitizeDiagnosticEntry({event:'completion-source-binding',phase:'completion',reason:'source_binding_arrival_missing',
      url:'https://private.test/',text:'PRIVATE'})).toEqual({schemaVersion:1,event:'completion-source-binding',
      phase:'completion',reason:'source_binding_arrival_missing'});
  });
  it('keeps a closed reread comparison while dropping its evidence and digest', () => {
    expect(sanitizeDiagnosticEntry({ event: 'agent-additional-evidence-read-comparison', phase: 'completion',
      reason: 'read_projection_unchanged', text: 'PRIVATE', digest: 'PRIVATE' })).toEqual({ schemaVersion: 1,
      event: 'agent-additional-evidence-read-comparison', phase: 'completion', reason: 'read_projection_unchanged' });
  });
  it('retains a bounded goal retry event without retaining page or model text', () => {
    expect(sanitizeDiagnosticEntry({ event: 'goal-assessment-retry', phase: 'completion', generation: 3,
      reason: 'external_assessment_unavailable', prompt: 'PRIVATE_PAGE', response: 'PRIVATE_RESPONSE' }))
      .toEqual({ schemaVersion: 1, event: 'goal-assessment-retry', phase: 'completion', generation: 3,
        reason: 'external_assessment_unavailable' });
  });
  it('retains invalid completion contract as a closed diagnostic code', () => {
    expect(sanitizeDiagnosticEntry({ event: 'verification-error', phase: 'completion', stage: 'completion_external_reasoning',
      reasonCode: 'completion_contract_invalid', response: 'PRIVATE_RESPONSE' })).toEqual({ schemaVersion: 1,
      event: 'verification-error', phase: 'completion', stage: 'completion_external_reasoning', reasonCode: 'completion_contract_invalid' });
  });
  it('records visual triage decisions without prompt or page content', () => {
    expect(sanitizeDiagnosticEntry({ event: 'pre-action-visual-triage', decision: 'structured_or_current', reason: 'applied',
      phase: 'verification', actionType: 'click', latencyMs: 27, prompt: 'PRIVATE_PAGE' })).toEqual({ schemaVersion: 1,
      event: 'pre-action-visual-triage', decision: 'structured_or_current', reason: 'applied',
      phase: 'verification', actionType: 'click', latencyMs: 27 });
  });
  it.each(['planner_hint', 'standalone_triage'])('retains the closed visual triage source %s', source => {
    expect(sanitizeDiagnosticEntry({ event: 'pre-action-visual-triage', source, prompt: 'PRIVATE_PAGE' }))
      .toEqual({ schemaVersion: 1, event: 'pre-action-visual-triage', source });
  });
  it.each([
    ['pixels_needed', 'applied'], ['structured_or_unavailable', 'applied'], ['uncertain', 'applied'],
    ['invalid', 'invalid_response'], ['unavailable', 'unavailable']
  ])('keeps only closed evidence-triage categories (%s/%s)', (decision, reason) => {
    expect(sanitizeDiagnosticEntry({ event: 'visual-evidence-triage', phase: 'effect', decision, reason,
      latencyMs: 12, prompt: 'PRIVATE_PAGE', response: 'PRIVATE_MODEL_RESPONSE', image: 'PRIVATE_IMAGE' }))
      .toEqual({ schemaVersion: 1, event: 'visual-evidence-triage', phase: 'effect', decision, reason, latencyMs: 12 });
  });
  it('records why visual completion escalation was or was not eligible without task content', () => {
    expect(sanitizeDiagnosticEntry({ event: 'visual-completion-escalation-gate', phase: 'completion', generation: 4,
      decision: 'consent_unavailable', objective: 'PRIVATE', response: 'PRIVATE' })).toEqual({ schemaVersion: 1,
      event: 'visual-completion-escalation-gate', phase: 'completion', generation: 4, decision: 'consent_unavailable' });
    expect(sanitizeDiagnosticEntry({ event: 'visual-completion-escalation-gate', decision: 'PRIVATE', response: 'PRIVATE' }))
      .toEqual({ schemaVersion: 1, event: 'visual-completion-escalation-gate' });
  });
  it('correlates visual frame capture using closed metadata and drops image payloads', () => {
    const rawCaptureId = '550e8400-e29b-41d4-a716-446655440000';
    const opaqueCaptureId = opaqueDiagnosticReference(rawCaptureId);
    expect(sanitizeDiagnosticEntry({ event: 'visual-frame-capture', phase: 'completion', generation: 4,
      captureSequence: 2, captureId: rawCaptureId, outcome: 'captured', latencyMs: 31, base64Bytes: 8192,
      image: 'PRIVATE_IMAGE', pageText: 'PRIVATE_PAGE', url: 'https://private.test/' })).toEqual({
      schemaVersion: 1, event: 'visual-frame-capture', phase: 'completion', generation: 4,
      captureSequence: 2, captureId: opaqueCaptureId, outcome: 'captured', latencyMs: 31, base64Bytes: 8192
    });
    expect(sanitizeDiagnosticEntry({ event: 'visual-provider-assessment', phase: 'completion', generation: 4,
      captureSequence: 2, captureId: rawCaptureId, outcome: 'started', latencyMs: 0 })).toMatchObject({ captureId: opaqueCaptureId });
    const invalid = sanitizeDiagnosticEntry({ event: 'visual-frame-capture', phase: 'effect', generation: 4,
      captureSequence: 3, outcome: 'PRIVATE_OUTCOME', image: 'PRIVATE_IMAGE' });
    expect(invalid).not.toHaveProperty('image');
    expect(JSON.stringify(invalid)).not.toContain('PRIVATE_');
  });
  it('correlates visual provider call outcome with a capture sequence without payload data', () => {
    expect(sanitizeDiagnosticEntry({ event: 'visual-provider-assessment', phase: 'completion', generation: 4,
      captureSequence: 2, outcome: 'resolved', latencyMs: 10840, prompt: 'PRIVATE', image: 'PRIVATE_IMAGE' })).toEqual({
      schemaVersion: 1, event: 'visual-provider-assessment', phase: 'completion', generation: 4,
      captureSequence: 2, outcome: 'resolved', latencyMs: 10840
    });
    const invalid = sanitizeDiagnosticEntry({ event: 'visual-provider-assessment', phase: 'effect', generation: 4,
      captureSequence: 3, outcome: 'PRIVATE_OUTCOME', image: 'PRIVATE_IMAGE' });
    expect(JSON.stringify(invalid)).not.toContain('PRIVATE_');
  });
  it('keeps closed review availability reasons without persisting provider text', () => {
    for (const reasonCode of ['completion_review_unqualified', 'completion_review_unavailable', 'completion_review_intent_mismatch', 'completion_review_invalid', 'completion_review_provider_failure']) {
      expect(sanitizeDiagnosticEntry({ event: 'verification-error', phase: 'completion', stage: 'completion_independent_review',
        reasonCode, message: 'PRIVATE_MODEL_RESPONSE' })).toEqual({ schemaVersion: 1, event: 'verification-error',
        phase: 'completion', stage: 'completion_independent_review', reasonCode });
    }
  });
  it('preserves extractive mismatch as a closed category without the answer', () => {
    for (const reason of ['source_binding_answer_not_extract', 'source_binding_presentation_normalized', 'extractive_missing_sentence', 'extractive_order_or_repetition', 'extractive_gap', 'extractive_diagnostic_unavailable']) {
      expect(sanitizeDiagnosticEntry({event:'completion-source-binding',phase:'completion',reason,answer:'PRIVATE',text:'PRIVATE_SOURCE'}))
        .toEqual({schemaVersion:1,event:'completion-source-binding',phase:'completion',reason});
    }
  });
  it('persists metadata without chat, page, URL, command, credential or exception content', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-diagnostic-test-'));
    const file = path.join(dir, 'session.json');
    const secret = 'PRIVATE_ALPHANUMERIC_VALUE_123456';
    try {
      appendSanitizedDiagnostic(file, { event: 'chat', text: secret, detail: secret, message: secret,
        previousUrl: `https://example.test/${secret}`, command: { type: 'replaceText', data: { text: secret } },
        evidence: [{ value: secret }], image: secret, password: secret, timestamp: secret, role: 'assistant', tabId: secret });
      const raw = readFileSync(file, 'utf8');
      expect(raw).not.toContain(secret);
      expect(raw).not.toContain('https://');
      expect(JSON.parse(raw)).toMatchObject({ schemaVersion: 1, event: 'chat', role: 'assistant' });
      expect(JSON.parse(raw).timestamp).toMatch(/^\d{4}-/);
      if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('keeps correlation stable without serializing raw identifiers or configured model names', () => {
    const a = sanitizeDiagnosticEntry({ event: 'rust-task-step', taskId: 'private-task', tabId: 'private-tab', model: 'private-model', eventSequence: 1 });
    const b = sanitizeDiagnosticEntry({ event: 'rust-task-stopped', taskId: 'private-task', tabId: 'private-tab', eventSequence: 2 });
    expect(a.taskId).toBe(b.taskId); expect(a.tabId).toBe(b.tabId);
    expect(a.taskId).not.toBe('private-task'); expect(a.taskId).toMatch(/^[a-f0-9]{32}$/);
    expect(JSON.stringify([a, b])).not.toMatch(/private-(task|tab|model)/);
    expect([a.eventSequence, b.eventSequence]).toEqual([1, 2]);
  });
  it('does not treat arbitrary error names, reason text or event names as safe diagnostic codes', () => {
    const secret = 'lowercaseprivatemarker';
    const result = sanitizeDiagnosticEntry({ event: secret, reason: secret, errorName: secret, source: secret });
    expect(result.event).toBe('diagnostic-event');
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(sanitizeDiagnosticEntry({ event: 'command-error', errorName: 'TypeError', actionType: 'click' })).toMatchObject({ errorName: 'TypeError', actionType: 'click' });
  expect(sanitizeDiagnosticEntry({ event: 'agent-task-failed', phase: 'observation', reasonCode: 'operation_failed', errorName: 'Error',
    text: 'PRIVATE_PROMPT', response: 'PRIVATE_MODEL_OUTPUT' })).toEqual({ schemaVersion: 1, event: 'agent-task-failed', phase: 'observation', reasonCode: 'operation_failed', errorName: 'Error' });
  expect(sanitizeDiagnosticEntry({ event: 'chat-intent-assessment-failed', stage: 'response_validation', reasonCode: 'invalid_intent_assessment_json', errorName: 'SyntaxError' }))
    .toMatchObject({ event: 'chat-intent-assessment-failed', stage: 'response_validation', reasonCode: 'invalid_intent_assessment_json', errorName: 'SyntaxError' });
  });
  it('retains only the closed Laya gate and fallback reason for diagnosis', () => {
    expect(sanitizeDiagnosticEntry({ event: 'laya-decision', gate: 'completion-triage', reason: 'not-ready',
      latencyMs: 0, prompt: 'PRIVATE_PAGE_TEXT' })).toEqual({ schemaVersion: 1,
      event: 'laya-decision', gate: 'completion-triage', reason: 'not-ready', latencyMs: 0 });
    const unknown = sanitizeDiagnosticEntry({ event: 'laya-decision', gate: 'PRIVATE_GATE', reason: 'PRIVATE_REASON' });
    expect(JSON.stringify(unknown)).not.toContain('PRIVATE_');
    expect(unknown).not.toHaveProperty('gate');
    expect(unknown).not.toHaveProperty('reason');
  });
  it('retains closed completion assessment stages and failure codes only', () => {
    const privateValue = 'PRIVATE_PROVIDER_RESPONSE';
    const result = sanitizeDiagnosticEntry({ event: 'verification-error', phase: 'completion',
      stage: 'completion_external_reasoning', reasonCode: 'provider_transport_failure',
      errorName: 'Error', provider: 'openai', message: privateValue, response: privateValue });
    expect(result).toMatchObject({ event: 'verification-error', phase: 'completion',
      stage: 'completion_external_reasoning', reasonCode: 'provider_transport_failure',
      errorName: 'Error', provider: 'openai' });
    expect(JSON.stringify(result)).not.toContain(privateValue);
    const unknown = sanitizeDiagnosticEntry({ event: 'verification-error', phase: 'completion',
      stage: privateValue, reasonCode: privateValue });
    expect(JSON.stringify(unknown)).not.toContain(privateValue);
  });
  it('retains closed recovery failure reasons without model output or free text', () => {
    expect(sanitizeDiagnosticEntry({ event: 'rust-recovery-decision', decision: 'reject',
      reason: 'invalid_enqueue', text: 'PRIVATE_MODEL_OUTPUT' })).toEqual({ schemaVersion: 1,
      event: 'rust-recovery-decision', decision: 'reject', reason: 'invalid_enqueue' });
    const unknown = sanitizeDiagnosticEntry({ event: 'rust-recovery-decision', reason: 'PRIVATE_REASON' });
    expect(JSON.stringify(unknown)).not.toContain('PRIVATE_');
    expect(unknown).not.toHaveProperty('reason');
  });
  it('retains planning failure stage and recovery counters without prompt or provider text', () => {
    const diagnostic = sanitizeDiagnosticEntry({ event: 'agent-task-failed', phase: 'planning', stage: 'planning_request',
      reasonCode: 'operation_failed', errorName: 'Error', provider: 'openai', message: 'PRIVATE_MODEL_ERROR' });
    const recovery = sanitizeDiagnosticEntry({ event: 'rust-recovery-context', phase: 'planning_failure',
      reason: 'provider_failed', recoveryRound: 2, externalAttempts: 3, externalFailures: 2,
      externalProviderFailures: 1, externalProposalRejections: 1, lastInferenceFailure: 'provider_error',
      repeatedWithoutProgress: 2, helpEligible: false, text: 'PRIVATE_MODEL_OUTPUT' });
    expect(diagnostic).toMatchObject({ event: 'agent-task-failed', phase: 'planning', stage: 'planning_request',
      reasonCode: 'operation_failed', errorName: 'Error', provider: 'openai' });
    expect(recovery).toMatchObject({ event: 'rust-recovery-context', phase: 'planning_failure',
      reason: 'provider_failed', recoveryRound: 2, externalAttempts: 3, externalFailures: 2,
      externalProviderFailures: 1, externalProposalRejections: 1, lastInferenceFailure: 'provider_error',
      repeatedWithoutProgress: 2, helpEligible: false });
    expect(JSON.stringify([diagnostic, recovery])).not.toContain('PRIVATE_MODEL');
  });
  it('classifies provider failures into closed diagnostic codes without retaining response text', () => {
    expect(safeAgentFailureDiagnosticCode(new Error('provider request failed; body: PRIVATE_RESPONSE'))).toBe('provider_transport_failure');
    expect(safeAgentFailureDiagnosticCode(new Error('provider returned HTTP 429: PRIVATE_RESPONSE'))).toBe('provider_rejected_request');
    expect(safeAgentFailureDiagnosticCode(new Error('provider returned invalid JSON: PRIVATE_RESPONSE'))).toBe('provider_invalid_response');
    expect(sanitizeDiagnosticEntry({ event: 'agent-task-failed', phase: 'planning', reasonCode: 'provider_transport_failure',
      provider: 'openai', errorName: 'Error', text: 'PRIVATE_PROMPT' })).toEqual({ schemaVersion: 1, event: 'agent-task-failed',
      phase: 'planning', reasonCode: 'provider_transport_failure', provider: 'openai', errorName: 'Error' });
  });
  it('retains only allowlisted provider rejection status and machine fields', () => {
    const details = safeProviderRejectionDiagnostics(new Error('provider returned HTTP 400 code=invalid_json_schema type=invalid_request_error param=response_format message=PRIVATE_PROMPT'));
    expect(details).toEqual({ providerStatus: 400, providerErrorCode: 'invalid_json_schema',
      providerErrorType: 'invalid_request_error', providerErrorParam: 'response_format' });
    const sanitized = sanitizeDiagnosticEntry({ event: 'verification-error', phase: 'completion', stage: 'completion_external_reasoning',
      reasonCode: 'provider_rejected_request', errorName: 'Error', ...details, response: 'PRIVATE_PROMPT' });
    expect(sanitized).toMatchObject({ providerStatus: 400, providerErrorCode: 'invalid_json_schema',
      providerErrorType: 'invalid_request_error', providerErrorParam: 'response_format' });
    const untrusted = safeProviderRejectionDiagnostics(new Error('provider returned HTTP 400 code=PRIVATE_PROMPT type=private type param=private/body'));
    expect(JSON.stringify(untrusted)).not.toContain('PRIVATE_PROMPT');
    expect(untrusted).toEqual({ providerStatus: 400, providerErrorCode: 'other', providerErrorType: 'other' });
  });
  it('uses the sidecar rejection code without persisting its message', () => {
    const denied = new AgentSidecarRejectedError('permission_denied', 'PRIVATE_PAGE_TEXT');
    expect(safeAgentFailure(denied).code).toBe('permission_denied');
    expect(safeAgentFailureDiagnosticCode(denied)).toBe('permission_denied');
    expect(sanitizeDiagnosticEntry({ event: 'agent-task-failed', phase: 'planning', reasonCode: safeAgentFailureDiagnosticCode(denied),
      errorName: denied.name, message: denied.message })).toEqual({ schemaVersion: 1, event: 'agent-task-failed',
      phase: 'planning', reasonCode: 'permission_denied', errorName: 'Error' });
    const unknown = new AgentSidecarRejectedError('arbitrary-private-code', 'PRIVATE_PAGE_TEXT');
    expect(safeAgentFailureDiagnosticCode(unknown)).toBe('sidecar_rejected');
    expect(JSON.stringify(sanitizeDiagnosticEntry({ event: 'agent-task-failed', reasonCode: safeAgentFailureDiagnosticCode(unknown),
      message: unknown.message, sidecarCode: unknown.sidecarCode }))).not.toContain('PRIVATE');
  });
  it('retains only closed native policy denial reasons for task diagnosis', () => {
    const denied = new AgentSidecarRejectedError('permission_denied', 'policy_denied:unsupported_action_destination');
    expect(safeAgentFailure(denied).code).toBe('permission_denied');
    expect(safeAgentFailureDiagnosticCode(denied)).toBe('policy_unsupported_action_destination');
    expect(sanitizeDiagnosticEntry({ event: 'agent-task-failed', phase: 'planning',
      reasonCode: safeAgentFailureDiagnosticCode(denied), errorName: denied.name })).toMatchObject({
      event: 'agent-task-failed', reasonCode: 'policy_unsupported_action_destination',
    });
    const arbitrary = new AgentSidecarRejectedError('permission_denied', 'policy_denied:private-user-rule-secret');
    expect(safeAgentFailureDiagnosticCode(arbitrary)).toBe('permission_denied');
    expect(JSON.stringify(sanitizeDiagnosticEntry({ event: 'agent-task-failed',
      reasonCode: safeAgentFailureDiagnosticCode(arbitrary), message: arbitrary.message }))).not.toContain('private-user-rule-secret');

    // Preserve the closed policy reason when a wrapper/duplicate module copy
    // keeps the protocol code but loses the class prototype.
    const wrapped = Object.assign(new Error('policy_denied:unsupported_action_destination'), {
      sidecarCode: 'permission_denied',
    });
    expect(safeAgentFailureDiagnosticCode(wrapped)).toBe('policy_unsupported_action_destination');
    const wrappedPrivate = Object.assign(new Error('policy_denied:private-user-rule-secret'), {
      sidecarCode: 'permission_denied',
    });
    expect(safeAgentFailureDiagnosticCode(wrappedPrivate)).toBe('permission_denied');
  });
  it('retains closed action response validation codes without retaining model output', () => {
    const invalid = new AgentSidecarRejectedError('invalid_typed_expectation', 'PRIVATE_MODEL_OUTPUT');
    const diagnostic = sanitizeDiagnosticEntry({ event: 'agent-task-failed', phase: 'planning',
      reasonCode: safeAgentFailureDiagnosticCode(invalid), message: invalid.message });
    expect(diagnostic).toMatchObject({ event: 'agent-task-failed', reasonCode: 'invalid_typed_expectation' });
    expect(JSON.stringify(diagnostic)).not.toContain('PRIVATE_MODEL_OUTPUT');
  });
  it('distinguishes an unsupported URL scheme without recording the URL', () => {
    const denied = new AgentSidecarRejectedError('permission_denied', 'policy_denied:unsupported_action_destination_scheme');
    const diagnostic = sanitizeDiagnosticEntry({ event: 'agent-task-failed', phase: 'planning',
      reasonCode: safeAgentFailureDiagnosticCode(denied), message: denied.message });
    expect(diagnostic).toMatchObject({ event: 'agent-task-failed', reasonCode: 'policy_unsupported_action_destination_scheme' });
    expect(JSON.stringify(diagnostic)).not.toContain('https://');

    const navigated = new AgentSidecarRejectedError('permission_denied',
      'policy_denied:unsupported_action_destination_scheme_navigate');
    expect(safeAgentFailureDiagnosticCode(navigated)).toBe('policy_unsupported_action_destination_scheme_navigate');
    expect(sanitizeDiagnosticEntry({ event: 'agent-task-failed', phase: 'planning',
      reasonCode: safeAgentFailureDiagnosticCode(navigated) })).toMatchObject({
      event: 'agent-task-failed', reasonCode: 'policy_unsupported_action_destination_scheme_navigate',
    });
  });
  it('drops unknown structures and invalid numeric or boolean metadata rather than coercing it', () => {
    const result = sanitizeDiagnosticEntry({ event: 'session-start', attempt: 'private', eventSequence: -1, generation: Infinity,
      busy: 'private', nested: { secret: 'private' }, state: { secret: 'private' } });
    expect(result).toEqual({ schemaVersion: 1, event: 'session-start' });
  });
});

it('retains the checkpoint commit event while hashing identity/phase and dropping all checkpoint content', () => {
  const value = sanitizeDiagnosticEntry({ event: 'agent-operational-checkpoint-committed', eventSequence: 7,
    taskId: 'private-task', profileId: 'private-profile', tabId: 'private-tab', generation: 3, objectiveRevision: 2,
    phase: 'observeTask', text: 'PRIVATE_CHECKPOINT_VALUE', payload: { value: 'PRIVATE_CHECKPOINT_VALUE' }, fields: ['PRIVATE_CHECKPOINT_VALUE'], storage: { partition: 'private:secret' } });
  expect(value).toMatchObject({ event: 'agent-operational-checkpoint-committed', eventSequence: 7, generation: 3, objectiveRevision: 2 });
  expect(value.taskId).not.toBe('private-task'); expect(value.phaseId).toMatch(/^[a-f0-9]{32}$/);
  expect(JSON.stringify(value)).not.toContain('PRIVATE_CHECKPOINT_VALUE'); expect(value).not.toHaveProperty('storage'); expect(value).not.toHaveProperty('fields');
});


it('retains controlled effect, impact, policy and state codes needed to reconstruct a decision', () => {
  const row = sanitizeDiagnosticEntry({ event: 'rust-effect-assessed', taskId: 'task-private', actionId: 'action-private',
    eventSequence: 9, objectiveRevision: 2, beforeGeneration: 3, afterGeneration: 4,
    effect: 'not_confirmed', impact: 'requires_adaptation', taskStatus: 'Planning',
    permission: 'ask', source: 'rust_policy', verificationOutcome: 'inconclusive', actionType: 'native_tool' });
  expect(row).toMatchObject({ event: 'rust-effect-assessed', eventSequence: 9, objectiveRevision: 2,
    effect: 'not_confirmed', impact: 'requires_adaptation', taskStatus: 'Planning', permission: 'ask',
    source: 'rust_policy', verificationOutcome: 'inconclusive', actionType: 'native_tool' });
  expect(JSON.stringify(row)).not.toMatch(/task-private|action-private/);
  const unknown = sanitizeDiagnosticEntry({ event: 'rust-effect-assessed', effect: 'SYNTHETIC_PRIVATE_EFFECT', impact: 'SYNTHETIC_PRIVATE_IMPACT', permission: 'SYNTHETIC_PRIVATE_PERMISSION' });
  expect(JSON.stringify(unknown)).not.toContain('SYNTHETIC_PRIVATE');
  expect(unknown).not.toHaveProperty('effect'); expect(unknown).toHaveProperty('effectId');
});

it('keeps only closed assessment reason and stage codes while dropping raw observed details', () => {
  for (const reason of ASSESSMENT_INVALIDATION_REASONS) for (const trigger of ASSESSMENT_INVALIDATION_STAGES) {
    expect(sanitizeDiagnosticEntry({event:'completion-assessment-invalidated',phase:'completion',reason,trigger,
      text:'SYNTHETIC_PRIVATE_OBSERVATION',fields:[{value:'SYNTHETIC_PRIVATE_VALUE'}]})).toEqual({schemaVersion:1,event:'completion-assessment-invalidated',phase:'completion',reason,trigger});
  }
  const unknown=sanitizeDiagnosticEntry({event:'completion-assessment-invalidated',reason:'SYNTHETIC_PRIVATE_REASON',trigger:'SYNTHETIC_PRIVATE_STAGE'});
  expect(unknown.reasonId).toMatch(/^[a-f0-9]{32}$/);expect(unknown.triggerId).toMatch(/^[a-f0-9]{32}$/);expect(JSON.stringify(unknown)).not.toContain('SYNTHETIC_PRIVATE');
});

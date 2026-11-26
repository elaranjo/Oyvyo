import { ASSESSMENT_INVALIDATION_REASONS, ASSESSMENT_INVALIDATION_STAGES } from '../security/assessment_invalidation';
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appendSanitizedDiagnostic, sanitizeDiagnosticEntry } from '../security/agent_diagnostics';
import { AgentSidecarRejectedError, safeAgentFailure, safeAgentFailureDiagnosticCode, safeProviderRejectionDiagnostics } from '../security/agent_failure';

describe('diagnostic data boundary', () => {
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

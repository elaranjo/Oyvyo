import { describe, expect, it } from 'vitest';
import { latestFailureIsRepeatedAction, validateRecoveryContext, type RecoveryDiagnosticTrace, type SidecarRecoveryContext } from '../core/recovery_context';
import type { TaskAcknowledgement } from '../core/task_acknowledgement';

const ack: TaskAcknowledgement = { operation: 'agent_next_action', task_id: 'task', profile_id: 'profile', tab_id: 'tab',
  objective_revision: 2, observation_generation: 3, observation_fingerprint: 'a'.repeat(64), action_id: null, action_generation: null };
const context: SidecarRecoveryContext = {
  schema_version: 1, task_id: 'task', objective_revision: 2, observation_generation: 3, counter_scope: 'action_planning',
  recovery_round: 1, round_local_failures: 1, round_external_attempts: 1, round_external_failures: 0,
  total_inference: { local_attempts: 5, local_failures: 3, external_attempts: 2, external_failures: 1, invalid_outputs: 2 },
  external_status: 'proposal_received', last_inference_failure: 'invalid_output', assistance_reason: null,
  requires_independent_recovery: true, repeated_without_progress: 1, execution_failures: 1,
  action_budget_used: 2, action_budget_limit: 10, help_eligible: false,
};

describe('read-only Rust recovery contract', () => {
  it('keeps provider failures, proposed strategies, operation budget and eligibility distinct', () => {
    const result = validateRecoveryContext(context, ack, { step_count: 2 });
    expect(result.external_status).toBe('proposal_received');
    expect(result.help_eligible).toBe(false);
    expect(result.total_inference.external_failures).toBe(1);
    expect(result.action_budget_used).toBe(2);
    expect(result).not.toBe(context);
  });
  it.each([
    { schema_version: 2 }, { task_id: 'foreign' }, { objective_revision: 1 }, { observation_generation: 2 },
    { counter_scope: 'all_model_calls' }, { external_status: 'approved' }, { last_inference_failure: 'network_guess' },
    { assistance_reason: 'low_confidence' }, { permission: 'allow' }, { action_budget_used: -1 },
    { round_local_failures: 65536 }, { repeated_without_progress: 256 }, { recovery_round: 1.5 },
    { help_eligible: true }, { requires_independent_recovery: 'yes' }, { action_budget_limit: 0 },
  ])('rejects malformed, foreign or authority-bearing metadata: %j', mutation => {
    expect(() => validateRecoveryContext({ ...context, ...mutation }, ack, { step_count: 2 })).toThrow();
  });
  it('rejects unknown nested fields and inconsistent action budget', () => {
    expect(() => validateRecoveryContext({ ...context, total_inference: { ...context.total_inference, commands: [] } }, ack, {})).toThrow();
    expect(() => validateRecoveryContext(context, ack, { step_count: 3 })).toThrow();
  });
  it('preserves cumulative counters and budget while allowing a fresh bounded round', () => {
    const next = { ...context, recovery_round: 2, round_local_failures: 0, round_external_attempts: 0 };
    expect(validateRecoveryContext(next, ack, { step_count: 2 }, context)).toEqual(next);
    expect(() => validateRecoveryContext({ ...next, action_budget_used: 1 }, ack, { step_count: 1 }, context)).toThrow();
    expect(() => validateRecoveryContext({ ...next, total_inference: { ...context.total_inference, invalid_outputs: 0 } }, ack, {}, context)).toThrow();
    expect(() => validateRecoveryContext({ ...context, round_local_failures: 0 }, ack, { step_count: 2 }, context)).toThrow();
  });
});

describe('negotiated planning failure breakdown', () => {
  const breakdown = {schema_version:1 as const,total_provider_failures:1,round_provider_failures:0,total_proposal_rejections:0,round_proposal_rejections:0};
  const expanded = {...context,failure_breakdown:breakdown};
  it('accepts exact correlated counters only when requested and preserves legacy shape', () => {
    expect(validateRecoveryContext(expanded,ack,{step_count:2},undefined,true).failure_breakdown).toEqual(breakdown);
    expect(() => validateRecoveryContext(expanded,ack,{step_count:2})).toThrow();
    expect(() => validateRecoveryContext(context,ack,{step_count:2},undefined,true)).toThrow();
    expect(validateRecoveryContext(context,ack,{step_count:2}).failure_breakdown).toBeUndefined();
  });
  it.each([
    {schema_version:2},{total_provider_failures:-1},{total_provider_failures:65536},{total_provider_failures:0.5},
    {total_provider_failures:'1'},{total_provider_failures:2},{round_provider_failures:1},
    {permission:'allow'},{round_proposal_rejections:1},{total_proposal_rejections:1},
  ])('rejects malformed, inconsistent or authority-bearing breakdown: %j', change => {
    expect(() => validateRecoveryContext({...expanded,failure_breakdown:{...breakdown,...change}},ack,{step_count:2},undefined,true)).toThrow();
  });
  it('does not allow reclassification or same-round rollback and permits a bounded new round', () => {
    const prior = {...context,round_external_failures:2,total_inference:{...context.total_inference,external_failures:2},
      failure_breakdown:{schema_version:1 as const,total_provider_failures:1,round_provider_failures:1,total_proposal_rejections:1,round_proposal_rejections:1}};
    const next = {...prior,recovery_round:2,round_external_failures:0,failure_breakdown:{...prior.failure_breakdown,round_provider_failures:0,round_proposal_rejections:0}};
    expect(validateRecoveryContext(next,ack,{step_count:2},prior,true)).toEqual(next);
    expect(() => validateRecoveryContext({...prior,failure_breakdown:{...prior.failure_breakdown,total_provider_failures:0,total_proposal_rejections:2}},ack,{step_count:2},prior,true)).toThrow();
    expect(() => validateRecoveryContext({...prior,failure_breakdown:{...prior.failure_breakdown,round_provider_failures:0,round_proposal_rejections:2}},ack,{step_count:2},prior,true)).toThrow();
    expect(() => validateRecoveryContext(context,ack,{step_count:2},expanded)).toThrow();
  });
  it('matches the saturating aggregate without integer overflow or invented zeroes', () => {
    const saturated = {...context,round_external_failures:65535,total_inference:{...context.total_inference,external_failures:65535},
      failure_breakdown:{schema_version:1 as const,total_provider_failures:65535,round_provider_failures:65535,total_proposal_rejections:65535,round_proposal_rejections:65535}};
    expect(validateRecoveryContext(saturated,ack,{step_count:2},undefined,true).failure_breakdown).toEqual(saturated.failure_breakdown);
  });
});

describe('negotiated closed recovery diagnostics', () => {
  const trace = { schema_version: 1, events: [{ sequence: 1, at_ms: 1790000000000, decision: 'proposed', reason: 'assistance_proposal' },
    { sequence: 2, at_ms: 1790000000001, decision: 'investigate', reason: 'safe_current_investigation' }], omitted: 0 };
  const packet = () => ({ ...context, failure_breakdown: { schema_version: 1, total_provider_failures: 1, round_provider_failures: 0,
    total_proposal_rejections: 0, round_proposal_rejections: 0, diagnostic_trace: structuredClone(trace) } });
  it('accepts only a requested next-action trace and preserves diagnostic data without authority', () => {
    const result = validateRecoveryContext(packet(), ack, {step_count:2}, undefined, true, true);
    expect(result.failure_breakdown?.diagnostic_trace).toEqual(trace);
    expect(() => validateRecoveryContext(packet(), ack, {step_count:2}, undefined, true)).toThrow();
    expect(() => validateRecoveryContext(packet(), {...ack,operation:'agent_get_state'}, {step_count:2}, undefined, true, true)).toThrow();
  });
  it('attributes the current repeated-action failure only from the final event of a complete trace', () => {
    const event = (sequence: number, reason: RecoveryDiagnosticTrace['events'][number]['reason'], decision: RecoveryDiagnosticTrace['events'][number]['decision'] = 'reject') =>
      ({ sequence, at_ms: sequence, reason, decision });
    const repeated = event(1, 'repeated_action');
    expect(latestFailureIsRepeatedAction({ schema_version: 1, events: [repeated], omitted: 0 })).toBe(true);
    expect(latestFailureIsRepeatedAction({ schema_version: 1, events: [repeated, event(2, 'provider_error')], omitted: 0 })).toBe(false);
    expect(latestFailureIsRepeatedAction({ schema_version: 1, events: [repeated], omitted: 1 })).toBe(false);
    expect(latestFailureIsRepeatedAction({ schema_version: 1, events: [], omitted: 0 })).toBe(false);
  });
  it.each([
    { decision: 'reject', reason: 'action_effect_invalid' },
    { decision: 'reject', reason: 'malformed_decision' }, { decision: 'reject', reason: 'empty_decision' },
    { decision: 'reject', reason: 'invalid_finish' }, { decision: 'reject', reason: 'invalid_enqueue' },
    { decision: 'reject', reason: 'missing_effect_dependency' }, { decision: 'reject', reason: 'repeated_action' },
    { decision: 'retry', reason: 'model_error' }, { decision: 'retry', reason: 'provider_error' },
    { decision: 'retry', reason: 'effect_unconfirmed' }, { decision: 'retry', reason: 'grounding_unavailable' },
    { decision: 'retry', reason: 'goal_assessment_unavailable' }, { decision: 'retry', reason: 'target_deferred' },
  ] as const)('accepts native planning recovery diagnostic $decision/$reason', event => {
    const value = packet() as any;
    value.failure_breakdown.diagnostic_trace.events = [{ sequence: 1, at_ms: 1790000000000, ...event }];
    expect(validateRecoveryContext(value, ack, { step_count: 2 }, undefined, true, true)
      .failure_breakdown?.diagnostic_trace?.events).toEqual(value.failure_breakdown.diagnostic_trace.events);
  });
  it.each(['missing','schema','timestamp','sequence','unknown-reason','mismatched-decision','authority','limit','omission','nested-array'])(
    'rejects malformed diagnostics %s before accepting recovery context', mutation => {
      const value:any = packet(), t=value.failure_breakdown.diagnostic_trace;
      if(mutation==='missing')delete value.failure_breakdown.diagnostic_trace;
      if(mutation==='schema')t.schema_version=2;
      if(mutation==='timestamp')t.events[0].at_ms=Number.MAX_SAFE_INTEGER+1;
      if(mutation==='sequence')t.events[1].sequence=1;
      if(mutation==='unknown-reason')t.events[0].reason='SYNTHETIC_PRIVATE_REASON';
      if(mutation==='mismatched-decision')t.events[0].decision='ask';
      if(mutation==='authority')t.events[0].permission='allow';
      if(mutation==='limit')t.events=Array.from({length:33},(_,i)=>({...trace.events[0],sequence:i+1}));
      if(mutation==='omission')t.omitted=1;
      if(mutation==='nested-array')t.events[0]=[];
      expect(() => validateRecoveryContext(value,ack,{step_count:2},undefined,true,true)).toThrow();
    });
  it('declares bounded overflow and keeps failure-counter validation independent', () => {
    const value:any=packet();value.failure_breakdown.diagnostic_trace.events=Array.from({length:32},(_,i)=>({...trace.events[0],sequence:i+1}));
    value.failure_breakdown.diagnostic_trace.omitted=4;
    expect(validateRecoveryContext(value,ack,{step_count:2},undefined,true,true).failure_breakdown?.diagnostic_trace?.omitted).toBe(4);
    value.failure_breakdown.total_provider_failures=0;
    expect(() => validateRecoveryContext(value,ack,{step_count:2},undefined,true,true)).toThrow();
  });
});


it.each([{decision:'escalate',reason:'external_planning_requested'},{decision:'reject',reason:'repetition_blocked'}])('accepts closed controller transition %j without relaxing scope', event => {
  const value={...context,failure_breakdown:{schema_version:1,total_provider_failures:1,round_provider_failures:0,total_proposal_rejections:0,round_proposal_rejections:0,
    diagnostic_trace:{schema_version:1,omitted:0,events:[{sequence:1,at_ms:1790000000000,...event}]}}};
  expect(validateRecoveryContext(value,ack,{step_count:2},undefined,true,true).failure_breakdown?.diagnostic_trace?.events[0].reason).toBe(event.reason);
  expect(()=>validateRecoveryContext(value,{...ack,observation_generation:2},{step_count:2},undefined,true,true)).toThrow();
});

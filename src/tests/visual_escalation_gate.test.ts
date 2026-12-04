import { describe, expect, it } from 'vitest';
import { visualEscalationGate, visualProbeFailureApplies, type VisualProbeFailureScope } from '../core/visual_escalation_gate';

const available = {
  recoveryPending: false,
  alreadyVisual: false,
  consentAvailable: true,
  plannerAvailable: true,
  modelAvailable: true,
  visionCapabilityAvailable: true,
};

describe('visual evidence escalation gate', () => {
  it('suppresses a repeated failed probe only for the same task, profile, model, and consent revision', () => {
    const rejected: VisualProbeFailureScope = { profileId: 'profile-a', objectiveRevision: 2, provider: 'openai',
      endpoint: undefined, model: 'gpt-5-mini', policyRevision: 'grant-1' };
    expect(visualProbeFailureApplies(rejected, { ...rejected })).toBe(true);
    expect(visualProbeFailureApplies(rejected, { ...rejected, objectiveRevision: 3 })).toBe(false);
    expect(visualProbeFailureApplies(rejected, { ...rejected, model: 'another-model' })).toBe(false);
    expect(visualProbeFailureApplies(rejected, { ...rejected, policyRevision: 'grant-2' })).toBe(false);
    expect(visualProbeFailureApplies(rejected, { ...rejected, profileId: 'profile-b' })).toBe(false);
  });

  it('allows consented visual triage for uncertain delivery and pending observation', () => {
    expect(visualEscalationGate({ ...available, completionStatus: 'uncertain' })).toEqual({ eligible: true, reason: 'eligible' });
    expect(visualEscalationGate({ ...available, completionStatus: 'pending', nextRequirementKind: 'observation' }))
      .toEqual({ eligible: true, reason: 'eligible' });
  });

  it('keeps action requests, missing consent, and unavailable capability closed', () => {
    expect(visualEscalationGate({ ...available, completionStatus: 'pending', nextRequirementKind: 'action' }).reason).toBe('action_pending');
    expect(visualEscalationGate({ ...available, consentAvailable: false }).reason).toBe('consent_unavailable');
    expect(visualEscalationGate({ ...available, visionCapabilityAvailable: false }).reason).toBe('capability_unavailable');
  });

  it('does not escalate recovery or repeat an already visual assessment', () => {
    expect(visualEscalationGate({ ...available, recoveryPending: true }).reason).toBe('recovery_restricted');
    expect(visualEscalationGate({ ...available, alreadyVisual: true }).reason).toBe('already_visual');
  });
});

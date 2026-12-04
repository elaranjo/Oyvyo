export type VisualEscalationReason =
  | 'recovery_restricted'
  | 'already_visual'
  | 'already_complete'
  | 'action_pending'
  | 'consent_unavailable'
  | 'planner_unavailable'
  | 'model_unavailable'
  | 'capability_unavailable'
  | 'eligible';

export interface VisualProbeFailureScope {
  profileId: string;
  objectiveRevision: number;
  provider: string;
  endpoint?: string;
  model: string;
  policyRevision: string;
}

export function visualProbeFailureApplies(previous: VisualProbeFailureScope | undefined, current: VisualProbeFailureScope): boolean {
  return Boolean(previous && previous.profileId === current.profileId && previous.objectiveRevision === current.objectiveRevision && previous.provider === current.provider &&
    previous.endpoint === current.endpoint && previous.model === current.model && previous.policyRevision === current.policyRevision);
}

export function visualEscalationGate(input: {
  recoveryPending: boolean;
  alreadyVisual: boolean;
  completionStatus?: 'complete' | 'pending' | 'uncertain';
  nextRequirementKind?: 'action' | 'observation';
  consentAvailable: boolean;
  plannerAvailable: boolean;
  modelAvailable: boolean;
  visionCapabilityAvailable: boolean;
}): { eligible: boolean; reason: VisualEscalationReason } {
  if (input.recoveryPending) return { eligible: false, reason: 'recovery_restricted' };
  if (input.alreadyVisual) return { eligible: false, reason: 'already_visual' };
  if (input.completionStatus === 'complete') return { eligible: false, reason: 'already_complete' };
  if (input.completionStatus === 'pending' && input.nextRequirementKind !== 'observation') {
    return { eligible: false, reason: 'action_pending' };
  }
  if (!input.consentAvailable) return { eligible: false, reason: 'consent_unavailable' };
  if (!input.plannerAvailable) return { eligible: false, reason: 'planner_unavailable' };
  if (!input.modelAvailable) return { eligible: false, reason: 'model_unavailable' };
  if (!input.visionCapabilityAvailable) return { eligible: false, reason: 'capability_unavailable' };
  return { eligible: true, reason: 'eligible' };
}

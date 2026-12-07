import type {
  SidecarEffectAssessment,
  SidecarEffectStatus,
  SidecarTaskImpact,
} from './rust_sidecar_client';

export interface ParsedEffectDecision {
  effect: SidecarEffectStatus;
  impact: SidecarTaskImpact;
  evidence: string[];
  uncertainty?: string;
}

export const EFFECT_DECISION_SCHEMA = {
  type: 'object',
  properties: {
    effect: { type: 'string', enum: ['confirmed', 'not_confirmed', 'uncertain'] },
    impact: { type: 'string', enum: ['nonblocking', 'requires_adaptation', 'error_or_blocked', 'uncertain'] },
    evidence: { type: 'array', items: { type: 'string', enum: ['before_page', 'after_page', 'visual_before', 'visual_after', 'native_after'] }, minItems: 2 },
    uncertainty: { type: ['string', 'null'] },
  },
  required: ['effect', 'impact', 'evidence', 'uncertainty'],
  additionalProperties: false,
} as const;

export function parseEffectDecisionObject(
  value: Record<string, unknown>,
): ParsedEffectDecision {
  const effect = value.effect;
  const impact = value.impact;
  const evidence = value.evidence;
  if (!(typeof value.uncertainty === 'string' || value.uncertainty === null) ||
      !(['confirmed', 'not_confirmed', 'uncertain'] as unknown[]).includes(effect) ||
      !(['nonblocking', 'requires_adaptation', 'error_or_blocked', 'uncertain'] as unknown[]).includes(impact) ||
      !Array.isArray(evidence) || evidence.length === 0 ||
      evidence.some(entry => !['before_page', 'after_page', 'visual_before', 'visual_after', 'native_after'].includes(String(entry)))) {
    throw new Error('effect assessor returned fields outside the verification contract');
  }
  const uncertainty = typeof value.uncertainty === 'string' ? value.uncertainty.trim() : undefined;
  if (effect === 'uncertain' && !uncertainty) throw new Error('uncertain effect assessment has no explanation');
  const acceptedEvidence = [...new Set(evidence as string[])];
  if (!acceptedEvidence.includes('before_page') || !acceptedEvidence.includes('after_page')) {
    throw new Error('effect assessment must cite both the starting and current page observations');
  }
  return { effect: effect as SidecarEffectStatus, impact: impact as SidecarTaskImpact, evidence: acceptedEvidence, uncertainty };
}

export interface EffectAssessmentProjection {
  taskId: string;
  objectiveRevision: number;
  actionId: string;
  beforeGeneration: number;
  afterGeneration: number;
  beforeFingerprint: string;
  afterFingerprint: string;
  beforeImageFingerprint?: string;
  afterImageFingerprint?: string;
  nativeAfterFingerprint?: string;
  decision: ParsedEffectDecision;
  directlyVerifiedVisual: boolean;
  assessor: SidecarEffectAssessment['assessor'];
}

/** Purely binds accepted claims to the exact observations that support them. */
export function projectEffectAssessment(input: EffectAssessmentProjection): SidecarEffectAssessment {
  const { decision } = input;
  const allowed = new Set(decision.evidence);
  const evidence: SidecarEffectAssessment['evidence'] = [];
  if (allowed.has('before_page')) evidence.push({ generation: input.beforeGeneration, source: 'page_observation', fingerprint: input.beforeFingerprint });
  if (allowed.has('after_page')) evidence.push({ generation: input.afterGeneration, source: 'page_observation', fingerprint: input.afterFingerprint });
  if (allowed.has('visual_after') && input.directlyVerifiedVisual && input.afterImageFingerprint) {
    evidence.push({ generation: input.afterGeneration, source: 'visual_reasoning_model', fingerprint: input.afterImageFingerprint });
  }
  if (allowed.has('visual_before') && input.directlyVerifiedVisual && input.beforeImageFingerprint) {
    evidence.push({ generation: input.beforeGeneration, source: 'visual_reasoning_model', fingerprint: input.beforeImageFingerprint });
  }
  if (allowed.has('native_after') && input.nativeAfterFingerprint) {
    evidence.push({ generation: input.afterGeneration, source: 'native_tool_observation', fingerprint: input.nativeAfterFingerprint });
  }
  return {
    taskId: input.taskId,
    objectiveRevision: input.objectiveRevision,
    actionId: input.actionId,
    beforeGeneration: input.beforeGeneration,
    afterGeneration: input.afterGeneration,
    effect: decision.effect,
    impact: decision.impact,
    evidence,
    assessor: input.assessor,
    uncertainty: decision.uncertainty,
  };
}

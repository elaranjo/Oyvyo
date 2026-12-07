import { describe, expect, it } from 'vitest';
import { parseAssessmentObject } from '../core/assessment_contract';
import { parseEffectDecisionObject, projectEffectAssessment } from '../core/effect_assessment';

describe('effect assessment contracts', () => {
  it.each([
    ['confirmed', 'nonblocking', ['before_page', 'after_page'], undefined],
    ['not_confirmed', 'requires_adaptation', ['before_page', 'after_page', 'native_after'], undefined],
    ['uncertain', 'uncertain', ['before_page', 'after_page'], 'The evidence is incomplete.'],
  ] as const)('parses the %s decision without dropping required evidence', (effect, impact, evidence, uncertainty) => {
    const parsed = parseEffectDecisionObject({ effect, impact, evidence, uncertainty: uncertainty ?? null });
    expect(parsed).toEqual({ effect, impact, evidence: [...evidence], uncertainty });
  });

  it('rejects unknown fields, missing page observations, and unexplained uncertainty', () => {
    expect(() => parseAssessmentObject('{"effect":"confirmed","impact":"nonblocking","evidence":["before_page","after_page"],"uncertainty":null,"extra":true}',
      'effect', ['effect', 'impact', 'evidence', 'uncertainty'])).toThrow(/outside its contract/);
    expect(() => parseEffectDecisionObject({ effect: 'confirmed', impact: 'nonblocking', evidence: ['after_page'], uncertainty: null }))
      .toThrow(/both the starting and current/);
    expect(() => parseEffectDecisionObject({ effect: 'uncertain', impact: 'uncertain', evidence: ['before_page', 'after_page'], uncertainty: null }))
      .toThrow(/no explanation/);
  });

  it('binds only accepted evidence to its observation generation and fingerprint', () => {
    const assessment = projectEffectAssessment({
      taskId: 'task', objectiveRevision: 4, actionId: 'action', beforeGeneration: 10, afterGeneration: 11,
      beforeFingerprint: 'before-page', afterFingerprint: 'after-page', beforeImageFingerprint: 'before-image',
      afterImageFingerprint: 'after-image', nativeAfterFingerprint: 'native-after', directlyVerifiedVisual: true,
      assessor: 'local_reasoning', decision: { effect: 'confirmed', impact: 'nonblocking',
        evidence: ['before_page', 'after_page', 'visual_before', 'visual_after', 'native_after'], uncertainty: undefined },
    });
    expect(assessment.evidence).toEqual([
      { generation: 10, source: 'page_observation', fingerprint: 'before-page' },
      { generation: 11, source: 'page_observation', fingerprint: 'after-page' },
      { generation: 11, source: 'visual_reasoning_model', fingerprint: 'after-image' },
      { generation: 10, source: 'visual_reasoning_model', fingerprint: 'before-image' },
      { generation: 11, source: 'native_tool_observation', fingerprint: 'native-after' },
    ]);
  });

  it('does not promote unverified image evidence or invent missing native evidence', () => {
    const assessment = projectEffectAssessment({
      taskId: 'task', objectiveRevision: 1, actionId: 'action', beforeGeneration: 1, afterGeneration: 2,
      beforeFingerprint: 'before', afterFingerprint: 'after', beforeImageFingerprint: 'before-image',
      afterImageFingerprint: 'after-image', directlyVerifiedVisual: false, assessor: 'runtime_invalidation',
      decision: { effect: 'uncertain', impact: 'uncertain', evidence: ['before_page', 'after_page', 'visual_before', 'visual_after', 'native_after'], uncertainty: 'No direct witness.' },
    });
    expect(assessment.evidence.map(item => item.source)).toEqual(['page_observation', 'page_observation']);
  });
});

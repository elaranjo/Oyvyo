import { describe, expect, it } from 'vitest';
import vectors from './fixtures/terminal_window_assessment.v1.json';
import { isTerminalWindowAssessment, terminalWindowAssessmentDigest, type TerminalWindowAssessment } from '../tools/terminal_window_assessment';
import { isNativeToolObservation } from '../tools/native_tool_observation';
describe('terminal effect and delivery are separate native contracts', () => {
 it('matches Rust vectors without page evidence or invented generations', () => {
  for (const vector of vectors.valid) {
   expect(isTerminalWindowAssessment(vector.packet)).toBe(true); expect(terminalWindowAssessmentDigest(vector.packet as TerminalWindowAssessment)).toBe(vector.sha256);
   expect(isNativeToolObservation(vector.packet)).toBe(false);
  }
 });
 it.each(['absent-close','runtime-confirmed','unknown-assessor','missing-uncertainty','false-uncertainty','missing-next','empty-next','complete-with-next','runtime-complete','uncertain-action','extra-page','extra-state','digest','missing-null-effect','missing-null-goal'])('rejects %s assessment', mutation => {
  const a: any = structuredClone(vectors.valid[0].packet);
  if (mutation === 'absent-close') a.closed=false;
  if (mutation === 'runtime-confirmed') a.decision.assessor='runtime_invalidation';
  if (mutation === 'unknown-assessor') a.decision.assessor='page_claim';
  if (mutation === 'missing-uncertainty') a.decision.effect='uncertain';
  if (mutation === 'false-uncertainty') a.decision.uncertainty='causal_attribution';
  if (['missing-next','empty-next','complete-with-next','runtime-complete','uncertain-action'].includes(mutation)) a.decision=structuredClone(vectors.valid[3].packet.decision);
  if (mutation === 'missing-next') a.decision.next_requirement=null;
  if (mutation === 'empty-next') a.decision.next_requirement.next_step='';
  if (mutation === 'complete-with-next') a.decision.status='complete';
  if (mutation === 'runtime-complete') a.decision={kind:'goal',assessor:'runtime_invalidation',status:'complete',next_requirement:null};
  if (mutation === 'uncertain-action') a.decision.status='uncertain';
  if (mutation === 'extra-page') a.page_text='private';
  if (mutation === 'extra-state') a.decision.approved=true;
  if (mutation === 'digest') a.evidence_sha256='G'.repeat(64);
  if (mutation === 'missing-null-effect') delete a.decision.uncertainty;
  if (mutation === 'missing-null-goal') {a.decision=structuredClone(vectors.valid[2].packet.decision);delete a.decision.next_requirement;}
  expect(isTerminalWindowAssessment(a)).toBe(false);
 });
});

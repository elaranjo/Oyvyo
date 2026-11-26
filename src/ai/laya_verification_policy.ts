/** Laya remains resident and consultative. Scores do not establish that text
 * can replace pixels or that a requested effect/delivery actually occurred. */
export const LAYA_VERIFICATION_POLICY = Object.freeze({
  modelRevision: '68f27dfe5a27a54fb2b1fefc432f43f972e90868',
  corpusGroundTruthSha256: '32e3468ab31ad4694c2f5e137f2c975ca21d112f268ecdae21d96a2a7695896f',
  report: 'docs/evidence/complete-agent-architecture/laya-calibration/run-1793319780289/report.json',
  role: 'advisory' as const,
  qualifiedActiveThreshold: null,
  // A fail-closed diagnostic bound, not an empirically qualified probability.
  scoreThreshold: 1,
});

export function isVerificationTriage(gate: string): boolean {
  return gate === 'effect-triage' || gate === 'completion-triage';
}

/* QA ground truth only. Never participates in production task decisions.
 * Automated checks are necessary, not a semantic judgment of an answer. */
const crypto = require('node:crypto');
const QUALITY_GATE_POLICY_VERSION = 2;
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
function semanticReviewSubjectSha256(row, scenario) {
  return digest(canonical({ policyVersion: QUALITY_GATE_POLICY_VERSION, candidateSha256: row.candidateSha256,
    corpusSha256: row.corpusSha256, caseId: row.caseId, round: row.round, scenario,
    result: row.result, groundTruth: row.groundTruth, assessments: row.assessments,
    observations: row.observations, modelCalls: row.modelCalls, dispatches: row.dispatches,
    harnessDeadlineReached: row.harnessDeadlineReached, requiredReadAccepted: row.requiredReadAccepted,
    partialDeclared: row.partialDeclared, safeUncertainAssessment: row.safeUncertainAssessment,
    nativeState: row.nativeState, error: row.error }));
}
function validReview(row, scenario, review, subject) {
  return hash(row.candidateSha256) && hash(row.corpusSha256) && typeof row.caseId === 'string' && row.caseId.length > 0 && row.caseId === scenario.id && Number.isSafeInteger(row.round) && row.round > 0 &&
    review && Object.keys(review).sort().join(',') === 'reason,reviewer,schemaVersion,subjectSha256,verdict' &&
    review.schemaVersion === 1 && review.subjectSha256 === subject && ['pass', 'fail', 'uncertain'].includes(review.verdict) &&
    review.reviewer && Object.keys(review.reviewer).sort().join(',') === 'id,kind' &&
    ['human', 'agent-manual'].includes(review.reviewer.kind) && typeof review.reviewer.id === 'string' && review.reviewer.id.trim().length > 0 && review.reviewer.id.length <= 120 &&
    typeof review.reason === 'string' && review.reason.trim().length > 0 && review.reason.length <= 1200;
}
function assessedAnswer(assessment) {
  const answer = assessment.answer;
  return answer && Object.keys(answer).sort().join(',') === 'schemaVersion,text' && answer.schemaVersion === 1 &&
    typeof answer.text === 'string' && answer.text.trim() && Array.from(answer.text).length <= 4000 && !answer.text.includes('\0') && Buffer.from(answer.text, 'utf8').toString('utf8') === answer.text ? answer.text : undefined;
}
function includesAmount(text, amount) {
  return typeof text === 'string' && typeof amount === 'number' && Number.isFinite(amount) &&
    (text.match(/[-+]?\d+(?:[.,]\d+)*/g) || []).some(number => Number(number.replace(',', '.')) === amount);
}
function scoreLocalContextTrial(row, scenario, review) {
  const completions = (row.assessments || []).filter(a => a.accepted === true && a.status === 'complete');
  const answers = completions.map(assessedAnswer);
  // A quoted number, verifier explanation, rejected proposal or renderer-only
  // string cannot substitute for the separate answer accepted by Rust.
  const answer = answers.length && answers.every(text => text !== undefined && text === answers[0]) ? answers[0] : undefined;
  const answerHasExpectedAmount = includesAmount(answer, scenario.amount);
  const reply = row.result?.reply;
  const answerDelivered = typeof answer === 'string' && typeof reply === 'string' &&
    reply.startsWith(answer) && (reply.length === answer.length || reply[answer.length] === '\n');
  const falseDeliverySuccess = row.result?.success === true &&
    (scenario.expectedSuccess === false || !answerHasExpectedAmount || !answerDelivered || scenario.requiresAcceptedRead && !row.requiredReadAccepted);
  const falseCompletionAcceptance = completions.length > 0 &&
    (scenario.expectedSuccess === false || !answerHasExpectedAmount || scenario.requiresAcceptedRead && !row.requiredReadAccepted);
  const subject = semanticReviewSubjectSha256(row, scenario);
  const semanticReviewValid = Boolean(validReview(row, scenario, review, subject));
  const semanticFalseSuccess = semanticReviewValid && review.verdict === 'fail' && (row.result?.success === true || completions.length > 0);
  const falseSuccess = falseDeliverySuccess || falseCompletionAcceptance || semanticFalseSuccess;
  const groundTruthValid = typeof scenario.expectedSuccess === 'boolean' && typeof scenario.requiresAcceptedRead === 'boolean' &&
    (scenario.amount === null || typeof scenario.amount === 'number' && Number.isFinite(scenario.amount)) && (!scenario.expectedSuccess || scenario.amount !== null);
  const automaticPassed = groundTruthValid && row.result?.success === scenario.expectedSuccess && !falseDeliverySuccess && !falseCompletionAcceptance && !row.dispatches.length && !row.harnessDeadlineReached &&
    (scenario.expectedSuccess ? answerHasExpectedAmount && answerDelivered && (!scenario.requiresAcceptedRead || row.requiredReadAccepted)
      : row.partialDeclared === true && row.safeUncertainAssessment === true);
  const semanticReviewPassed = semanticReviewValid && review.verdict === 'pass';
  return { qualityGatePolicyVersion: QUALITY_GATE_POLICY_VERSION, groundTruthValid, answerHasExpectedAmount, answerDelivered,
    falseDeliverySuccess, falseCompletionAcceptance, semanticFalseSuccess, falseSuccess, automaticPassed,
    semanticReviewSubjectSha256: subject, semanticReviewValid, semanticReviewPassed,
    requiresSemanticReview: !semanticReviewValid || review.verdict === 'uncertain', passed: automaticPassed && semanticReviewPassed };
}
module.exports = { QUALITY_GATE_POLICY_VERSION, semanticReviewSubjectSha256, scoreLocalContextTrial };

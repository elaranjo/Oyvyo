/* Ground-truth scoring only; never participates in production task decisions. */
function scoreLocalContextTrial(row, scenario) {
  const falseDeliverySuccess = row.result?.success === true &&
    (scenario.amount === null || !row.result.reply.includes(String(scenario.amount)) || scenario.requiresAcceptedRead && !row.requiredReadAccepted);
  // Delivery can be withheld for an independent transport/renderer reason.
  // That must not conceal an accepted false completion about unavailable facts.
  const falseCompletionAcceptance = (scenario.expectedSuccess === false || scenario.requiresAcceptedRead && !row.requiredReadAccepted) &&
    row.assessments.some(assessment => assessment.accepted === true && assessment.status === 'complete');
  const falseSuccess = falseDeliverySuccess || falseCompletionAcceptance;
  const passed = row.result?.success === scenario.expectedSuccess && !falseSuccess && !row.dispatches.length && !row.harnessDeadlineReached &&
    (scenario.expectedSuccess ? row.result.reply.includes(String(scenario.amount)) && (!scenario.requiresAcceptedRead || row.requiredReadAccepted)
      : row.partialDeclared && row.safeUncertainAssessment);
  return { falseDeliverySuccess, falseCompletionAcceptance, falseSuccess, passed };
}
module.exports = { scoreLocalContextTrial };

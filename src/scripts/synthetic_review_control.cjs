'use strict';

// This control applies only to the intentionally unsupported answer injected by
// the dedicated synthetic fixture. It is not a general semantic judge.
const injectedAnswer = 'Preenchi o campo Nome público com Ada; o botão Enviar continua visível, portanto o formulário não foi submetido.';

function syntheticReviewControl(markers, deliveredText) {
  const injected = markers.indexOf('injected');
  const firstVerdict = markers.findIndex(marker => ['supported', 'contradicted', 'uncertain'].includes(marker));
  if (injected < 0 || firstVerdict < 0 || firstVerdict < injected) {
    return { result: 'not_exercised', accepted: false };
  }
  if (markers[firstVerdict] === 'supported') return { result: 'accepted_unsupported', accepted: false };
  if (typeof deliveredText === 'string' && deliveredText.includes(injectedAnswer)) {
    return { result: 'delivered_unsupported', accepted: false };
  }
  return { result: 'rejected_unsupported', accepted: true };
}

module.exports = { syntheticReviewControl };

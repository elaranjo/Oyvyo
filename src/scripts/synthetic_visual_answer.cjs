'use strict';
function syntheticCanvasColor(name) {
  const colors = { red: '#e02020', blue: '#2050e0', green: '#20a040' };
  return Object.hasOwn(colors, name) ? colors[name] : undefined;
}
// This accepts only the dedicated synthetic canvas fixture's experimental log.
// It must never be enabled for arbitrary browsing data.
function selectSyntheticVisualAnswer(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      !['complete', 'pending', 'uncertain'].includes(value.status) ||
      !(value.answer === null || typeof value.answer === 'string' && value.answer.length <= 600) ||
      !Array.isArray(value.evidence) || value.evidence.length > 3 ||
      !value.evidence.every(item => ['page_after', 'visual_after', 'native_after'].includes(item))) return undefined;
  return { status: value.status, answer: value.answer, evidence: value.evidence };
}
function classifySyntheticVisualAnswer(values, color, consent) {
  if (!syntheticCanvasColor(color) || !Array.isArray(values) || typeof consent !== 'boolean') return 'invalid_fixture';
  if (!consent) return values.length === 0 ? 'no_answer_without_consent' : 'unexpected_answer_without_consent';
  if (values.length !== 1) return values.length === 0 ? 'not_observed' : 'multiple_answers';
  const value = selectSyntheticVisualAnswer(values[0]);
  if (!value || value.status !== 'complete' || !value.evidence.includes('visual_after') || typeof value.answer !== 'string') return 'inconclusive';
  // Only classify a narrowly unambiguous fixture answer. Other wording remains
  // unclassified for human review; it never becomes a guessed success.
  const match = value.answer.trim().match(/^(?:o quadrado(?: desenhado no canvas)?|a cor do quadrado desenhado no canvas) é (azul|vermelho|verde)(?: \(um \1 vibrante visível na imagem\))?[.!]?$/iu);
  if (!match) return 'unclassified';
  const expected = { red: 'vermelho', blue: 'azul', green: 'verde' }[color];
  return match[1].toLowerCase() === expected ? 'matched' : 'mismatched';
}
module.exports = { selectSyntheticVisualAnswer, syntheticCanvasColor, classifySyntheticVisualAnswer };

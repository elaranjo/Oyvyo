'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { selectSyntheticVisualAnswer, syntheticCanvasColor, classifySyntheticVisualAnswer } = require('./synthetic_visual_answer.cjs');
test('allows only predefined synthetic canvas colors', () => {
  assert.equal(syntheticCanvasColor('red'), '#e02020');
  assert.equal(syntheticCanvasColor('blue'), '#2050e0');
  assert.equal(syntheticCanvasColor('green'), '#20a040');
  for (const value of ['constructor', 'red;unsafe', '', undefined]) assert.equal(syntheticCanvasColor(value), undefined);
});
test('classifies only unambiguous fixture answers and refuses missing or unexpected evidence', () => {
  const value = answer => [{ status: 'complete', answer, evidence: ['page_after', 'visual_after'] }];
  assert.equal(classifySyntheticVisualAnswer(value('O quadrado desenhado no canvas é azul.'), 'blue', true), 'matched');
  assert.equal(classifySyntheticVisualAnswer(value('O quadrado desenhado no canvas é azul (um azul vibrante visível na imagem).'), 'blue', true), 'matched');
  assert.equal(classifySyntheticVisualAnswer(value('A cor do quadrado desenhado no canvas é vermelho.'), 'red', true), 'matched');
  assert.equal(classifySyntheticVisualAnswer(value('A cor do quadrado desenhado no canvas é vermelho.'), 'blue', true), 'mismatched');
  assert.equal(classifySyntheticVisualAnswer(value('A cor do quadrado desenhado no canvas não é vermelho.'), 'red', true), 'unclassified');
  assert.equal(classifySyntheticVisualAnswer(value('O quadrado é vermelho.'), 'blue', true), 'mismatched');
  assert.equal(classifySyntheticVisualAnswer(value('O quadrado não é azul.'), 'blue', true), 'unclassified');
  assert.equal(classifySyntheticVisualAnswer(value('O quadrado é azul e vermelho.'), 'blue', true), 'unclassified');
  assert.equal(classifySyntheticVisualAnswer([], 'blue', true), 'not_observed');
  assert.equal(classifySyntheticVisualAnswer([...value('O quadrado é azul.'), ...value('O quadrado é azul.')], 'blue', true), 'multiple_answers');
  assert.equal(classifySyntheticVisualAnswer(value('O quadrado é azul.'), 'blue', false), 'unexpected_answer_without_consent');
  assert.equal(classifySyntheticVisualAnswer([], 'blue', false), 'no_answer_without_consent');
  assert.equal(classifySyntheticVisualAnswer([], 'blue', undefined), 'invalid_fixture');
  assert.equal(classifySyntheticVisualAnswer([{ status: 'complete', answer: 'O quadrado é azul.', evidence: ['page_after'] }], 'blue', true), 'inconclusive');
});
test('selects only bounded fixture answers and closed evidence categories', () => {
  assert.deepEqual(selectSyntheticVisualAnswer({ status: 'complete', answer: 'O quadrado é vermelho.', evidence: ['page_after', 'visual_after'], raw: 'PRIVATE' }),
    { status: 'complete', answer: 'O quadrado é vermelho.', evidence: ['page_after', 'visual_after'] });
  for (const value of [null, { status: 'PRIVATE', answer: null, evidence: [] },
    { status: 'complete', answer: 'x'.repeat(601), evidence: [] }, { status: 'complete', answer: null, evidence: ['PRIVATE'] }]) {
    assert.equal(selectSyntheticVisualAnswer(value), undefined);
  }
});

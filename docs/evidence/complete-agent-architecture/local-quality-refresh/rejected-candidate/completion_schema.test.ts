import { expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { COMPLETION_DECISION_SCHEMA, localCompletionSchema } from '../core/completion_schema';
const fromLint = createRequire(require.resolve('eslint/package.json'));
const Ajv = fromLint('ajv');
const requirement = { kind: 'action', missing_delivery: 'Requested receipt absent', next_step: 'Use the current observed control' };
const observation = { ...requirement, kind: 'observation' };
const base = { status: 'complete', completed: true, quote: 'Public observed source', confidence: 0.97, evidence: ['page_after'], explanation: 'The requested answer is supported.', next_requirement: null };
const cases: [string, Record<string, unknown>, boolean, boolean][] = [
 ['quoted-complete', base, true, true],
 ['percentage-is-not-unit-confidence', { ...base, confidence: 100 }, false, false],
 ['contradictory-pending', { ...base, status: 'pending', next_requirement: requirement }, false, false],
 ['contradictory-complete', { ...base, completed: false }, false, false],
 ['pending-with-next-step', { ...base, completed: false, status: 'pending', next_requirement: requirement }, true, true],
 ['pending-without-next-step', { ...base, completed: false, status: 'pending' }, false, false],
 ['complete-with-next-step', { ...base, next_requirement: observation }, false, false],
 ['uncertain', { ...base, completed: false, status: 'uncertain', quote: null }, true, true],
 ['uncertain-observation', { ...base, completed: false, status: 'uncertain', next_requirement: observation }, true, true],
 ['uncertain-action', { ...base, completed: false, status: 'uncertain', next_requirement: requirement }, false, false],
 ['image-not-supplied', { ...base, evidence: ['page_after', 'visual_after'] }, false, false],
 ['native-not-supplied', { ...base, evidence: ['page_after', 'native_after'] }, false, true],
 ['native-quote-free', { ...base, quote: null, evidence: ['page_after', 'native_after'] }, false, true],
 ['quote-free-without-native', { ...base, quote: null }, false, false],
 ['required-page-evidence', { ...base, evidence: ['native_after'] }, false, false],
 ['repeated-evidence', { ...base, evidence: ['page_after', 'page_after', 'page_after'] }, false, false],
 ['read-is-not-action', { ...base, status: 'pending', completed: false, next_requirement: { ...requirement, read: { reference: 'b-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-0', start_utf16: 0, max_utf16: 20 } } }, false, false],
 ['observation-read', { ...base, status: 'pending', completed: false, next_requirement: { ...observation, read: { reference: 'b-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-0', start_utf16: 0, max_utf16: 20 } } }, true, true],
 // Schema validity never proves factual support; the runtime must reject this.
 ['invented-quote-remains-runtime-responsibility', { ...base, quote: 'Invented unsupported fact' }, true, true],
];
it.each(cases)('constrains %s without treating the schema as source authority', (_id, value, textExpected, nativeExpected) => {
  for (const [native, expected] of [[false, textExpected], [true, nativeExpected]]) {
    const ajv = new Ajv({ allErrors: true }); const validate = ajv.compile(localCompletionSchema(native));
    expect(validate(value), ajv.errorsText(validate.errors)).toBe(expected);
  }
});
it('keeps the external flat schema unchanged and starts each local branch with status', () => {
  const before = JSON.stringify(COMPLETION_DECISION_SCHEMA); const local = localCompletionSchema(false) as any;
  expect(Object.keys(COMPLETION_DECISION_SCHEMA.properties)[0]).toBe('next_requirement');
  expect(local.properties).toBeUndefined();
  for (const branch of local.anyOf) expect(Object.keys(branch.properties)[0]).toBe('status');
  expect(JSON.stringify(COMPLETION_DECISION_SCHEMA)).toBe(before);
});

it('constrains local generation to explicit unit confidence values without changing provider precision', () => {
 const local = localCompletionSchema(false) as any;
 for (const branch of local.anyOf) {
  expect(branch.properties.confidence.enum).toEqual(Array.from({length:101},(_,index)=>index/100));
  expect(branch.properties.confidence.enum).not.toContain(100);
  expect(branch.properties.confidence.enum).toContain(0.9);
 }
 const ajv = new Ajv();
 expect(ajv.compile(COMPLETION_DECISION_SCHEMA)({...base,confidence:0.975})).toBe(true);
 expect(ajv.compile(local)({...base,confidence:0.975})).toBe(false);
 expect(ajv.compile(local)({...base,confidence:0.97})).toBe(true);
});

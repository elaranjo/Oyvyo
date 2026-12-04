import { expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { COMPLETION_DECISION_SCHEMA, localCompletionSchema, completionDecisionSchema } from '../core/completion_schema';
const fromLint = createRequire(require.resolve('eslint/package.json'));
const Ajv = fromLint('ajv');
const requirement = { kind: 'action', missing_delivery: 'Requested receipt absent', next_step: 'Use the current observed control', read: null };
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

it('requires an explicit versioned answer only in the negotiated schema',()=>{
 for(const schema of [completionDecisionSchema(true),localCompletionSchema(false,true),localCompletionSchema(true,true)]){
  const ajv=new Ajv({allErrors:true}),validate=ajv.compile(schema);
  expect(validate(base)).toBe(false);
  expect(validate({...base,answer:{schema_version:1,text:'The public answer is supported.'}}),ajv.errorsText(validate.errors)).toBe(true);
  expect(validate({...base,answer:{schema_version:2,text:'Public'}})).toBe(false);
  expect(validate({...base,answer:{schema_version:1,text:'Public',permission:'allow'}})).toBe(false);
  expect(validate({...base,completed:false,status:'pending',next_requirement:requirement,answer:null}),ajv.errorsText(validate.errors)).toBe(true);
 }
});
it('keeps the complete/answer and pending/null relationship in the local grammar',()=>{
 const ajv=new Ajv({allErrors:true}),validate=ajv.compile(localCompletionSchema(false,true));
 expect(validate({...base,answer:null})).toBe(false);
 expect(validate({...base,completed:false,status:'pending',next_requirement:requirement,answer:{schema_version:1,text:'Premature'}})).toBe(false);
});

it.each([0, 2])('external schema forbids pairing an action with a structural read (sources=%s)', sourceCount => {
  const ajv = new Ajv({ allErrors: true });
  const validate = ajv.compile(completionDecisionSchema(true, sourceCount));
  const read = { reference: 'b-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-0', start_utf16: 0, max_utf16: 20 };
  const source = sourceCount ? { source_id: null } : {};
  const output = { ...base, status: 'pending', completed: false, answer: null,
    ...(sourceCount ? { source_quotes: [] } : {}),
    next_requirement: { ...requirement, ...source, read } };
  expect(validate(output)).toBe(false);
  expect(validate({ ...output, next_requirement: { ...output.next_requirement, read: null } }), ajv.errorsText(validate.errors)).toBe(true);
  expect(validate({ ...output, next_requirement: { ...output.next_requirement, kind: 'observation' } }), ajv.errorsText(validate.errors)).toBe(true);
});

it('limits structural reads to references supplied in the current observation', () => {
  const ref = 'b-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-0';
  const other = 'b-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee-1';
  const ajv = new Ajv({ allErrors: true });
  const output = { ...base, status: 'pending', completed: false, answer: null,
    next_requirement: { ...observation, read: { reference: ref, start_utf16: 0, max_utf16: 20 } } };
  const available = ajv.compile(completionDecisionSchema(true, 0, [ref]));
  expect(available(output), ajv.errorsText(available.errors)).toBe(true);
  expect(available({ ...output, next_requirement: { ...output.next_requirement, read: { ...output.next_requirement.read, reference: other } } })).toBe(false);
  const unavailable = ajv.compile(completionDecisionSchema(true, 0, []));
  expect(unavailable(output)).toBe(false);
  expect(unavailable({ ...output, next_requirement: { ...output.next_requirement, read: null } })).toBe(true);
  const withSources = ajv.compile(completionDecisionSchema(true, 2, [ref]));
  expect(withSources({ ...output, source_quotes: [], next_requirement: { ...output.next_requirement, source_id: null } }), ajv.errorsText(withSources.errors)).toBe(true);
});


it.each(['complete', 'pending', 'uncertain'] as const)('bounds local generated quotes without reducing answer/source context: %s', status => {
 const ajv = new Ajv({allErrors:true});
 const value = {...base, status, completed: status === 'complete', next_requirement: status === 'complete' ? null : status === 'pending' ? requirement : null, answer: status === 'complete' ? {schema_version:1,text:'A'.repeat(4000)} : null};
 for(const native of [false,true]) {
  const validate = ajv.compile(localCompletionSchema(native,true));
  expect(validate({...value,quote:'q'.repeat(512)}),ajv.errorsText(validate.errors)).toBe(true);
  expect(validate({...value,quote:'q'.repeat(513)})).toBe(false);
 }
 // The external schema/host parser keep their existing contract. This is a
 // decoder budget, not truncation/coercion of model output or observed text.
 expect(ajv.compile(completionDecisionSchema(true))({...value,quote:'q'.repeat(513)})).toBe(true);
});

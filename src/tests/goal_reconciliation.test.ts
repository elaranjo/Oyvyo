import { describe, expect, it } from 'vitest';
import { NEXT_REQUIREMENT_SCHEMA, parseNextRequirement } from '../core/goal_reconciliation';

const requirement = { kind: 'action', missing_delivery: 'Search results are absent', next_step: 'Submit the observed query using its current control' };

describe('advisory next requirement boundary', () => {
  it('retains the missing delivery and grounded next step without inventing a command', () => {
    expect(parseNextRequirement(requirement, 'pending')).toEqual(requirement);
    expect(parseNextRequirement(null, 'complete')).toBeUndefined();
    expect(parseNextRequirement(null, 'uncertain')).toBeUndefined();
    expect(parseNextRequirement({ ...requirement, kind: 'observation' }, 'uncertain')).toMatchObject({ kind: 'observation' });
  });
  it.each([
    null, undefined, [], {}, { ...requirement, kind: 'execute' },
    { ...requirement, missing_delivery: ' ' }, { ...requirement, next_step: 'x'.repeat(401) },
    { ...requirement, next_step: '\0' }, { ...requirement, permission: 'allow' },
    { ...requirement, commands: [{ click: 1 }] },
  ])('rejects absent, malformed, oversized or authority-bearing pending requirements: %j', value => {
    expect(() => parseNextRequirement(value, 'pending')).toThrow();
  });
  it('rejects a next action under uncertainty and any next requirement after completion', () => {
    expect(() => parseNextRequirement(requirement, 'uncertain')).toThrow();
    expect(() => parseNextRequirement(requirement, 'complete')).toThrow();
  });
  it('uses the same Unicode character bound as Rust', () => {
    expect(parseNextRequirement({ ...requirement, next_step: '😀'.repeat(400) }, 'pending')?.next_step).toHaveLength(800);
    expect(() => parseNextRequirement({ ...requirement, next_step: '😀'.repeat(401) }, 'pending')).toThrow();
  });
});

it('retains a source choice without accepting arbitrary destinations from the assessment', () => {
  expect(parseNextRequirement({ ...requirement, source_id: 2 }, 'pending')?.source_id).toBe(2);
  expect(parseNextRequirement({ ...requirement, source_id: null }, 'pending')).toEqual(requirement);
  for (const id of [0, 33, 1.5, 'https://example.org']) {
    expect(() => parseNextRequirement({ ...requirement, source_id: id }, 'pending')).toThrow();
  }
});
it('requires a nullable read in the generation schema while accepting older omitted reads', () => {
  expect(NEXT_REQUIREMENT_SCHEMA.required).toEqual(expect.arrayContaining(Object.keys(NEXT_REQUIREMENT_SCHEMA.properties)));
  const base = { kind: 'action', missing_delivery: 'Needed', next_step: 'Inspect' };
  expect(parseNextRequirement({ ...base, read: null }, 'pending')).toEqual(base);
  expect(parseNextRequirement(base, 'pending')).toEqual(base);
});

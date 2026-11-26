import { describe, expect, it } from 'vitest';
import { parseNextRequirement } from '../core/goal_reconciliation';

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

import { describe, expect, it } from 'vitest';
import { resolveProfilePartition, extractProfileIdFromPartition } from '../profiles/partition_resolver';

describe('Profile Foundation - Partition Resolver (Task 2.3)', () => {
  it('resolves stable persistent partition string from valid profile ID', () => {
    const partition1 = resolveProfilePartition('prof_12345678abcdef01');
    const partition2 = resolveProfilePartition('prof_12345678abcdef01');

    expect(partition1).toBe('persist:profile-prof_12345678abcdef01');
    expect(partition1).toBe(partition2);
  });

  it('produces distinct partitions for different profile IDs', () => {
    const p1 = resolveProfilePartition('prof_userone12345678');
    const p2 = resolveProfilePartition('prof_usertwo12345678');

    expect(p1).not.toBe(p2);
  });

  it('refuses to resolve partition for malformed or path-traversal IDs', () => {
    expect(() => resolveProfilePartition('../etc/shadow')).toThrow(/not a valid profile ID/);
    expect(() => resolveProfilePartition('prof/path')).toThrow(/not a valid profile ID/);
    expect(() => resolveProfilePartition('')).toThrow(/not a valid profile ID/);
    expect(() => resolveProfilePartition('short')).toThrow(/not a valid profile ID/);
  });

  it('extracts valid profile ID from valid partition string', () => {
    const id = 'prof_extracttest1234';
    const partition = `persist:profile-${id}`;
    expect(extractProfileIdFromPartition(partition)).toBe(id);
    expect(extractProfileIdFromPartition('persist:nonprofile')).toBeUndefined();
    expect(extractProfileIdFromPartition('')).toBeUndefined();
  });
});

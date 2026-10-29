import { describe, expect, it } from 'vitest';
import { ProfileSwitchSequence } from '../profiles/profile_switch_sequence';

describe('ProfileSwitchSequence', () => {
  it('invalidates an earlier async switch when a newer choice starts', () => {
    const sequence = new ProfileSwitchSequence();
    const first = sequence.begin();
    const second = sequence.begin();

    expect(sequence.isCurrent(first)).toBe(false);
    expect(sequence.isCurrent(second)).toBe(true);
  });

  it('keeps a failed latest attempt from reviving a stale request', () => {
    const sequence = new ProfileSwitchSequence();
    const stale = sequence.begin();
    sequence.begin();

    expect(sequence.isCurrent(stale)).toBe(false);
  });

  it('commits profile state only for the current successful switch', () => {
    const sequence = new ProfileSwitchSequence();
    let activeProfile = 'profile-a';
    const stale = sequence.begin();
    const current = sequence.begin();

    expect(sequence.commitIfCurrent(stale, () => { activeProfile = 'profile-b'; })).toBe(false);
    expect(activeProfile).toBe('profile-a');
    expect(sequence.commitIfCurrent(current, () => { activeProfile = 'profile-c'; })).toBe(true);
    expect(activeProfile).toBe('profile-c');
  });
});

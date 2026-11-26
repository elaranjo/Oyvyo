import { describe, it, expect } from 'vitest';
import { taskStorageForProfile, checkpointExpectation, validateCheckpointReply, minimizeCheckpointText } from '../core/operational_checkpoint';
import type { TaskAcknowledgement } from '../core/task_acknowledgement';
const known: TaskAcknowledgement = { operation: 'agent_start', task_id: 'task', profile_id: 'profile', tab_id: 'tab', objective_revision: 1,
  observation_generation: 0, observation_fingerprint: null, action_id: null, action_generation: null };
const storage = { kind: 'normal', profile_id: 'profile' };
const commit = () => ({ phase: 'commit', storage: { ...storage }, source_sha256: 'a'.repeat(64), expected_revision: 0,
  texts: [{ text: 'Goal', needs_user_input: false }, { text: 'Strategy', needs_user_input: false }] });
describe('operational checkpoint closed contract', () => {
  it.each(['authority', 'foreign', 'revision', 'large-utf8', 'reference', 'partition'])('rejects invalid %s before transport', mutation => {
    const request: any = commit();
    if (mutation === 'authority') request.approval = true;
    if (mutation === 'foreign') request.storage = { ...storage, profile_id: 'foreign' };
    if (mutation === 'revision') request.expected_revision = Number.MAX_SAFE_INTEGER;
    if (mutation === 'large-utf8') request.texts[0].text = 'é'.repeat(8193);
    if (mutation === 'reference') request.texts[0].text = '[PRIVATE-INPUT:expired]';
    if (mutation === 'partition') request.storage = { kind: 'private', profile_id: 'profile', partition: 'persist:profile-profile' };
    expect(() => checkpointExpectation(request, known)).toThrow();
  });
  it('retains a detached expectation containing correlation primitives only', () => {
    const request = commit(); const expected = checkpointExpectation(request, known); request.storage.profile_id = 'changed'; request.texts[0].text = 'PRIVATE';
    expect(expected.storage.profile_id).toBe('profile'); expect(JSON.stringify(expected)).not.toContain('PRIVATE'); expect(expected).not.toHaveProperty('texts');
  });
  it('checks commit against exact source and revision before accepting a record hash', () => {
    const expected = checkpointExpectation(commit(), known);
    const reply = { phase: 'committed', schema_version: 1, scope: expected.scope, storage, source_sha256: 'a'.repeat(64), revision: 1, record_sha256: 'c'.repeat(64) };
    expect(validateCheckpointReply(reply, expected)).toEqual(reply);
    expect(() => validateCheckpointReply({ ...reply, source_sha256: 'b'.repeat(64) }, expected)).toThrow();
    expect(() => validateCheckpointReply({ ...reply, texts: ['secret'] }, expected)).toThrow();
  });
  it('retires closed and unterminated private references and preserves required input loss', () => {
    for (const original of ['Use [private-input:expired]', 'Use [PRIVATE-INPUT:unfinished']) {
      expect(minimizeCheckpointText(original, { text: original, needs_user_input: false })).toEqual({ text: 'Use [redacted]', needs_user_input: true });
    }
    expect(minimizeCheckpointText('Public', { text: 'Public', needs_user_input: true }).needs_user_input).toBe(true);
  });
});

describe('trusted task partition selection', () => {
  it('uses the canonical partition rather than a profile name to determine privacy', () => {
    expect(taskStorageForProfile({ id: 'private-looking', partition: 'persist:profile-private-looking' })).toEqual({ kind: 'normal', profile_id: 'private-looking' });
    expect(taskStorageForProfile({ id: 'normal', partition: 'private:session' })).toEqual({ kind: 'private', profile_id: 'normal', partition: 'private:session' });
  });
  it.each(['persist:profile-foreign', 'persist:private', '', 'private:', 'private:../normal'])('rejects unrecognized partition %s', partition => {
    expect(() => taskStorageForProfile({ id: 'profile', partition })).toThrow();
  });
});

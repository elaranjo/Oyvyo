import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appendSanitizedDiagnostic, sanitizeDiagnosticEntry } from '../security/agent_diagnostics';

describe('diagnostic data boundary', () => {
  it('persists metadata without chat, page, URL, command, credential or exception content', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-diagnostic-test-'));
    const file = path.join(dir, 'session.json');
    const secret = 'PRIVATE_ALPHANUMERIC_VALUE_123456';
    try {
      appendSanitizedDiagnostic(file, { event: 'chat', text: secret, detail: secret, message: secret,
        previousUrl: `https://example.test/${secret}`, command: { type: 'replaceText', data: { text: secret } },
        evidence: [{ value: secret }], image: secret, password: secret, timestamp: secret, role: 'assistant', tabId: secret });
      const raw = readFileSync(file, 'utf8');
      expect(raw).not.toContain(secret);
      expect(raw).not.toContain('https://');
      expect(JSON.parse(raw)).toMatchObject({ schemaVersion: 1, event: 'chat', role: 'assistant' });
      expect(JSON.parse(raw).timestamp).toMatch(/^\d{4}-/);
      if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('keeps correlation stable without serializing raw identifiers or configured model names', () => {
    const a = sanitizeDiagnosticEntry({ event: 'rust-task-step', taskId: 'private-task', tabId: 'private-tab', model: 'private-model', eventSequence: 1 });
    const b = sanitizeDiagnosticEntry({ event: 'rust-task-stopped', taskId: 'private-task', tabId: 'private-tab', eventSequence: 2 });
    expect(a.taskId).toBe(b.taskId); expect(a.tabId).toBe(b.tabId);
    expect(a.taskId).not.toBe('private-task'); expect(a.taskId).toMatch(/^[a-f0-9]{32}$/);
    expect(JSON.stringify([a, b])).not.toMatch(/private-(task|tab|model)/);
    expect([a.eventSequence, b.eventSequence]).toEqual([1, 2]);
  });
  it('does not treat arbitrary error names, reason text or event names as safe diagnostic codes', () => {
    const secret = 'lowercaseprivatemarker';
    const result = sanitizeDiagnosticEntry({ event: secret, reason: secret, errorName: secret, source: secret });
    expect(result.event).toBe('diagnostic-event');
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(sanitizeDiagnosticEntry({ event: 'command-error', errorName: 'TypeError', actionType: 'click' })).toMatchObject({ errorName: 'TypeError', actionType: 'click' });
  });
  it('drops unknown structures and invalid numeric or boolean metadata rather than coercing it', () => {
    const result = sanitizeDiagnosticEntry({ event: 'session-start', attempt: 'private', eventSequence: -1, generation: Infinity,
      busy: 'private', nested: { secret: 'private' }, state: { secret: 'private' } });
    expect(result).toEqual({ schemaVersion: 1, event: 'session-start' });
  });
});

it('retains the checkpoint commit event while hashing identity/phase and dropping all checkpoint content', () => {
  const value = sanitizeDiagnosticEntry({ event: 'agent-operational-checkpoint-committed', eventSequence: 7,
    taskId: 'private-task', profileId: 'private-profile', tabId: 'private-tab', generation: 3, objectiveRevision: 2,
    phase: 'observeTask', text: 'PRIVATE_CHECKPOINT_VALUE', payload: { value: 'PRIVATE_CHECKPOINT_VALUE' }, fields: ['PRIVATE_CHECKPOINT_VALUE'], storage: { partition: 'private:secret' } });
  expect(value).toMatchObject({ event: 'agent-operational-checkpoint-committed', eventSequence: 7, generation: 3, objectiveRevision: 2 });
  expect(value.taskId).not.toBe('private-task'); expect(value.phaseId).toMatch(/^[a-f0-9]{32}$/);
  expect(JSON.stringify(value)).not.toContain('PRIVATE_CHECKPOINT_VALUE'); expect(value).not.toHaveProperty('storage'); expect(value).not.toHaveProperty('fields');
});


it('retains controlled effect, impact, policy and state codes needed to reconstruct a decision', () => {
  const row = sanitizeDiagnosticEntry({ event: 'rust-effect-assessed', taskId: 'task-private', actionId: 'action-private',
    eventSequence: 9, objectiveRevision: 2, beforeGeneration: 3, afterGeneration: 4,
    effect: 'not_confirmed', impact: 'requires_adaptation', taskStatus: 'Planning',
    permission: 'ask', source: 'rust_policy', verificationOutcome: 'inconclusive', actionType: 'native_tool' });
  expect(row).toMatchObject({ event: 'rust-effect-assessed', eventSequence: 9, objectiveRevision: 2,
    effect: 'not_confirmed', impact: 'requires_adaptation', taskStatus: 'Planning', permission: 'ask',
    source: 'rust_policy', verificationOutcome: 'inconclusive', actionType: 'native_tool' });
  expect(JSON.stringify(row)).not.toMatch(/task-private|action-private/);
  const unknown = sanitizeDiagnosticEntry({ event: 'rust-effect-assessed', effect: 'SYNTHETIC_PRIVATE_EFFECT', impact: 'SYNTHETIC_PRIVATE_IMPACT', permission: 'SYNTHETIC_PRIVATE_PERMISSION' });
  expect(JSON.stringify(unknown)).not.toContain('SYNTHETIC_PRIVATE');
  expect(unknown).not.toHaveProperty('effect'); expect(unknown).toHaveProperty('effectId');
});

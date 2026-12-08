import { expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createObservationId } from '../core/observation_id';
import { redactAgentText } from '../security/agent_context_privacy';

vi.mock('node:crypto', async importOriginal => {
  const crypto = await importOriginal<typeof import('node:crypto')>();
  return { ...crypto, randomUUID: vi.fn(crypto.randomUUID) };
});

it('keeps generated read and action references intact across evidence redaction', () => {
  const ambiguous = '44a92eb2-6a46-4930-8857-d9d62214e0f0';
  const publicId = 'bdcfedba-fedc-4bad-abcd-abfedcbafedc';
  expect(redactAgentText(ambiguous)).not.toBe(ambiguous);
  vi.mocked(randomUUID).mockReturnValueOnce(ambiguous).mockReturnValueOnce(publicId);
  const id = createObservationId();
  expect(id).toBe(publicId);
  for (const reference of [id, `region-${id}-12`, `a-${id}-255`]) {
    expect(redactAgentText(reference)).toBe(reference);
  }
});

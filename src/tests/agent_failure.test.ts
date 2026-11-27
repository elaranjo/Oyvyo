import { describe, expect, it } from 'vitest';
import { agentFailureMessage, safeAgentFailure } from '../security/agent_failure';
describe('untrusted failure feedback boundary', () => {
  it.each([
    ['cancelled', 'cancelled'], ['permission denied', 'permission_denied'], ['Ação rejeitada ou confirmação expirada', 'permission_denied'], ['Target absent', 'target_absent'],
    ['not editable', 'target_not_editable'], ['disabled', 'target_disabled'], ['stale', 'target_stale'],
    ['request timed out', 'timeout'], ['sidecar exited', 'sidecar_unavailable'], ['does not provide capability', 'capability_unavailable'],
    ['Private observation redaction capacity is unavailable', 'observation_privacy_unavailable'],
    ['Raw export inspection capacity unavailable', 'observation_privacy_unavailable'],
    ['authentication failed', 'authentication_failed'], ['arbitrary provider response', 'operation_failed'],
  ])('keeps the %s category without echoing private detail', (text, code) => {
    const marker = 'PRIVATE_FAILURE_VALUE_123456'; const error = new Error(`${text}: ${marker}`); error.name = marker;
    expect(safeAgentFailure(error)).toEqual({ code, name: 'UnknownError' });
    expect(agentFailureMessage(error)).toContain(`[${code}]`);
    expect(JSON.stringify([agentFailureMessage(error), agentFailureMessage(error, 'pt'), safeAgentFailure(error)])).not.toContain(marker);
  });
  it('does not stringify arbitrary thrown values or copy their properties', () => {
    const error = { password: 'PRIVATE', toString: () => { throw new Error('must not stringify'); } };
    expect(safeAgentFailure(error)).toEqual({ code: 'operation_failed', name: 'UnknownError' });
  });
});

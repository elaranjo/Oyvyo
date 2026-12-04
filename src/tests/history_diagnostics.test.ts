import { afterEach, describe, expect, it, vi } from 'vitest';
import { HistoryDiagnosticsLogger } from '../history/history_diagnostics';

describe('history diagnostics privacy', () => {
  afterEach(() => vi.restoreAllMocks());

  it('does not write profile identifiers to the console', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const profileId = 'SYNTHETIC_PRIVATE_PROFILE_742';
    const diagnostics = new HistoryDiagnosticsLogger();

    diagnostics.log({ operation: 'query', status: 'failed', profileId, errorCategory: 'storage_unavailable' });

    expect(warning).toHaveBeenCalledWith("[HistoryDiagnostics] Op 'query' failed. Category: storage_unavailable");
    expect(JSON.stringify(warning.mock.calls)).not.toContain(profileId);
    expect(diagnostics.getRecentEvents()[0].profileId).toBe(profileId);
  });
});

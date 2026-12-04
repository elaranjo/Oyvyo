import { afterEach, describe, expect, it, vi } from 'vitest';
import { logUiError } from '../ui/safe_error_log';

describe('renderer error logging', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs only a built-in error category, never the message or custom name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const marker = 'SYNTHETIC_PRIVATE_URL_TOKEN_731';
    const error = new Error(`https://private.test/?token=${marker}`);
    error.name = `PrivateError_${marker}`;

    logUiError('[HistoryPanel] Query failed', error, 'warn');

    expect(warn).toHaveBeenCalledWith('[HistoryPanel] Query failed', 'UnknownError');
    expect(JSON.stringify(warn.mock.calls)).not.toContain(marker);
  });
});

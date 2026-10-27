import { describe, expect, it } from 'vitest';
import { sanitizeUrlForLog } from '../security/log_redaction';

describe('sanitizeUrlForLog', () => {
  it('drops userinfo, path, query, and fragment from web URLs', () => {
    expect(sanitizeUrlForLog('https://user:pass@accounts.google.com/oauth/callback?code=secret&access_token=token#id_token'))
      .toBe('https://accounts.google.com/');
  });

  it('redacts URLs from private contexts entirely', () => {
    expect(sanitizeUrlForLog('https://private.example/path?token=secret', { privateContext: true }))
      .toBe('[private-url-redacted]');
  });

  it('does not log non-web or malformed URLs', () => {
    expect(sanitizeUrlForLog('file:///Users/person/private.pdf')).toBe('[non-web-url-redacted]');
    expect(sanitizeUrlForLog('not a url?code=secret')).toBe('[invalid-url-redacted]');
  });
});

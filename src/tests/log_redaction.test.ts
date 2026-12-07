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

  // Format-recognizable synthetic sentinels only; these tests make no provider requests.
  it.each(['sk-syntheticcredential123456', 'ghp_syntheticCredential123456789', 'AKIASYNTHETIC0000000'])('does not log a credential-like hostname (%s)', hostname => {
    expect(sanitizeUrlForLog(`https://${hostname}.example.test/path`)).toBe('[sensitive-host-redacted]');
  });

  it('keeps a normal hostname and port useful for diagnostics', () => {
    expect(sanitizeUrlForLog('https://public.example:8443/path?username=private')).toBe('https://public.example:8443/');
  });

  it('does not log non-web or malformed URLs', () => {
    expect(sanitizeUrlForLog('file:///Users/person/private.pdf')).toBe('[non-web-url-redacted]');
    expect(sanitizeUrlForLog('not a url?code=secret')).toBe('[invalid-url-redacted]');
  });
});

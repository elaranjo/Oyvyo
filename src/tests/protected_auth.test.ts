import { describe, expect, it, vi } from 'vitest';
import { isProtectedAuthUrl } from '../security/protected_auth';
import { immunizeWebContents } from '../main/tabs';

describe('protected authentication origins', () => {
  it('recognizes Google sign-in and common OAuth/SSO flows without protecting normal pages', () => {
    expect(isProtectedAuthUrl('https://accounts.google.com/v3/signin/identifier')).toBe(true);
    expect(isProtectedAuthUrl('https://tenant.okta.com/oauth2/v1/authorize')).toBe(true);
    expect(isProtectedAuthUrl('https://example.com/sso/start')).toBe(true);
    expect(isProtectedAuthUrl('https://github.com/login/oauth/authorize')).toBe(true);
    expect(isProtectedAuthUrl('https://github.com/openai/codex')).toBe(false);
    expect(isProtectedAuthUrl('https://mail.google.com/mail/u/0/')).toBe(false);
    expect(isProtectedAuthUrl('https://example.com/oauthentication-guide')).toBe(false);
    expect(isProtectedAuthUrl('https://example.com/news/signin-security')).toBe(false);
    expect(isProtectedAuthUrl('not a url')).toBe(false);
  });

  it('does not inject the window immunization script into protected documents', () => {
    const executeJavaScript = vi.fn(async () => undefined);
    const listeners = new Map<string, (...args: any[]) => void>();
    const webContents = {
      on: vi.fn((event: string, listener: (...args: any[]) => void) => listeners.set(event, listener)),
      getURL: vi.fn(() => 'https://accounts.google.com/v3/signin/identifier'),
      isDestroyed: vi.fn(() => false),
      executeJavaScript,
    };

    immunizeWebContents(webContents, 'https://accounts.google.com/v3/signin/identifier');
    listeners.get('dom-ready')?.();

    expect(executeJavaScript).not.toHaveBeenCalled();
  });

  it('still injects the window immunization script into ordinary pages', () => {
    const executeJavaScript = vi.fn(async () => undefined);
    const webContents = {
      on: vi.fn(),
      getURL: vi.fn(() => 'https://example.com/article'),
      isDestroyed: vi.fn(() => false),
      executeJavaScript,
    };

    immunizeWebContents(webContents, 'https://example.com/article');

    expect(executeJavaScript).toHaveBeenCalledTimes(1);
  });
});

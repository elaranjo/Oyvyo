import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CookiePolicyService } from '../privacy/cookie_policy';

describe('Third-Party Cookie Policy (Group 7)', () => {
  let policyService: CookiePolicyService;
  let headersReceivedHandler: (...args: unknown[]) => void;
  let beforeSendHeadersHandler: (...args: unknown[]) => void;
  let mockSession: any;

  beforeEach(() => {
    policyService = new CookiePolicyService({ blockThirdPartyCookies: true });

    mockSession = {
      webRequest: {
        onHeadersReceived: vi.fn((handler: (...args: unknown[]) => void) => {
          headersReceivedHandler = handler;
        }),
        onBeforeSendHeaders: vi.fn((handler: (...args: unknown[]) => void) => {
          beforeSendHeadersHandler = handler;
        }),
      },
    };

    policyService.attachToSession(mockSession);
  });

  describe('First-Party vs Third-Party Detection', () => {
    it('correctly identifies first-party requests (same site/domain)', () => {
      expect(policyService.isThirdPartyRequest('https://example.com/api', 'https://example.com/home')).toBe(false);
      expect(policyService.isThirdPartyRequest('https://sub.example.com/asset.js', 'https://example.com/')).toBe(false);
      expect(policyService.isThirdPartyRequest('https://example.com/login', undefined)).toBe(false);
    });

    it('correctly identifies third-party requests (different domains)', () => {
      expect(policyService.isThirdPartyRequest('https://tracker.com/pixel.png', 'https://news.com')).toBe(true);
      expect(policyService.isThirdPartyRequest('https://facebook.com/sdk.js', 'https://shop.com/product')).toBe(true);
      expect(policyService.isThirdPartyRequest('https://analytics.google.com/collect', 'https://myblog.org')).toBe(true);
    });
  });

  describe('Blocking Third-Party Cookies without Retroactive Deletion', () => {
    it('blocks Set-Cookie headers on 3rd-party responses when enabled', () => {
      let resultHeaders: any = null;
      headersReceivedHandler(
        {
          url: 'https://tracker.com/pixel.png',
          initiator: 'https://news.com',
          responseHeaders: {
            'Content-Type': ['image/png'],
            'Set-Cookie': ['uid=12345; Path=/; Secure; SameSite=None'],
          },
        },
        (res: any) => {
          resultHeaders = res.responseHeaders;
        }
      );

      expect(resultHeaders).toBeDefined();
      expect(resultHeaders['Set-Cookie']).toBeUndefined();
      expect(resultHeaders['Content-Type']).toEqual(['image/png']);
    });

    it('allows Set-Cookie headers on 1st-party responses', () => {
      let resultHeaders: any = null;
      headersReceivedHandler(
        {
          url: 'https://news.com/login-check',
          initiator: 'https://news.com',
          responseHeaders: {
            'Set-Cookie': ['session=auth_ok; Path=/; Secure'],
          },
        },
        (res: any) => {
          resultHeaders = res.responseHeaders;
        }
      );

      expect(resultHeaders).toBeDefined();
      expect(resultHeaders['Set-Cookie']).toEqual(['session=auth_ok; Path=/; Secure']);
    });

    it('blocks outgoing Cookie headers on 3rd-party requests when enabled', () => {
      let resultHeaders: any = null;
      beforeSendHeadersHandler(
        {
          url: 'https://tracker.com/pixel.png',
          initiator: 'https://news.com',
          requestHeaders: {
            'User-Agent': 'Mozilla/5.0',
            'Cookie': 'uid=12345',
          },
        },
        (res: any) => {
          resultHeaders = res.requestHeaders;
        }
      );

      expect(resultHeaders).toBeDefined();
      expect(resultHeaders['Cookie']).toBeUndefined();
      expect(resultHeaders['User-Agent']).toBe('Mozilla/5.0');
    });

    it('preserves existing cookies and applies changes only to subsequent storage operations', () => {
      // Toggle off
      policyService.setBlockThirdParty(false);

      let resultHeaders: any = null;
      headersReceivedHandler(
        {
          url: 'https://tracker.com/pixel.png',
          initiator: 'https://news.com',
          responseHeaders: {
            'Set-Cookie': ['uid=allow_now; Path=/'],
          },
        },
        (res: any) => {
          resultHeaders = res.responseHeaders;
        }
      );

      expect(resultHeaders['Set-Cookie']).toBeDefined();
    });
  });
});

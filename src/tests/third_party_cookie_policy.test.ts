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

    it('uses PSL registrable domains and schemeful site boundaries', () => {
      expect(policyService.isThirdPartyRequest('https://cdn.shop.example.co.uk/a', 'https://shop.example.co.uk/b')).toBe(false);
      expect(policyService.isThirdPartyRequest('https://shop.example.co.uk/', 'https://other.example.co.uk/')).toBe(false);
      expect(policyService.isThirdPartyRequest('https://example.co.uk/', 'https://other.co.uk/')).toBe(true);
      expect(policyService.isThirdPartyRequest('https://shop.store.com.br/', 'https://cdn.shop.store.com.br/')).toBe(false);
      expect(policyService.isThirdPartyRequest('https://shop.com.br/', 'https://other.com.br/')).toBe(true);
      expect(policyService.isThirdPartyRequest('https://cdn.user.github.io/', 'https://user.github.io/')).toBe(false);
      expect(policyService.isThirdPartyRequest('https://user-a.github.io/', 'https://user-b.github.io/')).toBe(true);
    });

    it('normalizes IDNs, ignores ports, and keeps scheme and host boundaries', () => {
      expect(policyService.isThirdPartyRequest('https://cdn.xn--bcher-kva.de:8443/', 'https://www.bücher.de:443/')).toBe(false);
      expect(policyService.isThirdPartyRequest('http://cdn.example.com/', 'https://www.example.com/')).toBe(true);
      expect(policyService.isThirdPartyRequest('https://127.0.0.1:8443/', 'https://127.0.0.1:3000/')).toBe(false);
      expect(policyService.isThirdPartyRequest('https://127.0.0.2/', 'https://127.0.0.1/')).toBe(true);
      expect(policyService.isThirdPartyRequest('http://app.localhost:8080/', 'http://localhost:3000/')).toBe(false);
    });
  });

  describe('Blocking Third-Party Cookies without Retroactive Deletion', () => {
    it('detaches session hooks and permits a clean re-attachment', () => {
      const session = mockSession;
      policyService.detachFromSession(session);

      expect(session.webRequest.onHeadersReceived).toHaveBeenLastCalledWith(null);
      expect(session.webRequest.onBeforeSendHeaders).toHaveBeenLastCalledWith(null);

      policyService.attachToSession(session);
      expect(session.webRequest.onHeadersReceived).toHaveBeenCalledTimes(3);
      expect(session.webRequest.onBeforeSendHeaders).toHaveBeenCalledTimes(3);
    });

    it('keeps cookie preferences independent for effective profile sessions', () => {
      let allowResult: any;
      let blockResult: any;
      const makeSession = (received: (value: any) => void) => ({
        webRequest: { onHeadersReceived: (handler: any) => received(handler), onBeforeSendHeaders: vi.fn() },
      });
      let allowHandler: any;
      let blockHandler: any;
      policyService.setBlockThirdParty(true, 'persist:profile-a');
      policyService.setBlockThirdParty(false, 'persist:profile-b');
      policyService.attachToSession(makeSession((handler) => { blockHandler = handler; }) as any, 'persist:profile-a');
      policyService.attachToSession(makeSession((handler) => { allowHandler = handler; }) as any, 'persist:profile-b');

      const details = { url: 'https://tracker.test/pixel', initiator: 'https://publisher.test', responseHeaders: { 'Set-Cookie': ['id=1'] } };
      blockHandler(details, (result: any) => { blockResult = result.responseHeaders; });
      allowHandler(details, (result: any) => { allowResult = result.responseHeaders; });
      expect(blockResult['Set-Cookie']).toBeUndefined();
      expect(allowResult['Set-Cookie']).toEqual(['id=1']);
    });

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

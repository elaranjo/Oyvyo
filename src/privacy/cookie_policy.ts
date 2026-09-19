import type { Session } from 'electron';
import { canonicalizeOrigin } from '../permissions/origin_resolver';

export interface CookiePolicyOptions {
  blockThirdPartyCookies?: boolean;
}

export class CookiePolicyService {
  private blockThirdParty = false;
  private attachedSessions = new WeakSet<Session>();

  constructor(options: CookiePolicyOptions = {}) {
    this.blockThirdParty = options.blockThirdPartyCookies ?? false;
  }

  public isBlockThirdPartyEnabled(): boolean {
    return this.blockThirdParty;
  }

  public setBlockThirdParty(enabled: boolean): void {
    this.blockThirdParty = enabled;
  }

  /**
   * Applies the cookie policy to an Electron session.
   * Intercepts webRequest headers to drop 3rd-party cookie sets and transmissions without retroactively deleting stored cookies.
   */
  public attachToSession(session: Session): void {
    if (!session?.webRequest || this.attachedSessions.has(session)) {
      return;
    }
    this.attachedSessions.add(session);

    // 1. Intercept incoming Set-Cookie headers on response
    session.webRequest.onHeadersReceived((details, callback) => {
      if (!this.blockThirdParty) {
        callback({ responseHeaders: details.responseHeaders });
        return;
      }

      const initiator = (details as any).initiator || (details as any).referrer;
      const isThirdParty = this.isThirdPartyRequest(details.url, initiator);
      if (isThirdParty && details.responseHeaders) {
        const headers = { ...details.responseHeaders };
        // Delete Set-Cookie headers in third party contexts
        delete headers['Set-Cookie'];
        delete headers['set-cookie'];
        callback({ responseHeaders: headers });
        return;
      }

      callback({ responseHeaders: details.responseHeaders });
    });

    // 2. Intercept outgoing Cookie headers on request
    session.webRequest.onBeforeSendHeaders((details, callback) => {
      if (!this.blockThirdParty) {
        callback({ requestHeaders: details.requestHeaders });
        return;
      }

      const initiator = (details as any).initiator || (details as any).referrer;
      const isThirdParty = this.isThirdPartyRequest(details.url, initiator);
      if (isThirdParty && details.requestHeaders) {
        const headers = { ...details.requestHeaders };
        delete headers['Cookie'];
        delete headers['cookie'];
        callback({ requestHeaders: headers });
        return;
      }

      callback({ requestHeaders: details.requestHeaders });
    });

  }

  /**
   * Determines if a target URL is 3rd party relative to the initiator origin.
   */
  public isThirdPartyRequest(targetUrl: string, initiatorOrigin?: string): boolean {
    if (!initiatorOrigin) {
      return false; // Direct navigation / address bar is always first party
    }

    const targetOrigin = canonicalizeOrigin(targetUrl);
    const topOrigin = canonicalizeOrigin(initiatorOrigin);

    if (!targetOrigin || !topOrigin) {
      return false;
    }

    try {
      const targetHost = new URL(targetOrigin).hostname.toLowerCase();
      const topHost = new URL(topOrigin).hostname.toLowerCase();

      if (targetHost === topHost) return false;

      // Extract eTLD+1 / registrable domain approximation
      const targetBase = this.getDomainBase(targetHost);
      const topBase = this.getDomainBase(topHost);

      return targetBase !== topBase;
    } catch {
      return false;
    }
  }

  private getDomainBase(hostname: string): string {
    const parts = hostname.split('.');
    if (parts.length <= 2) return hostname;
    return parts.slice(-2).join('.');
  }
}

export const cookiePolicyService = new CookiePolicyService();

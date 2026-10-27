import type { Session } from 'electron';
import { getDomain } from 'tldts';
import { canonicalizeOrigin } from '../permissions/origin_resolver';

export interface CookiePolicyOptions {
  blockThirdPartyCookies?: boolean;
}

export class CookiePolicyService {
  private policiesByPartition = new Map<string, boolean>();
  private attachedSessions = new WeakSet<Session>();
  private partitionBySession = new WeakMap<Session, string>();

  constructor(options: CookiePolicyOptions = {}) {
    this.policiesByPartition.set('default', options.blockThirdPartyCookies ?? false);
  }

  public isBlockThirdPartyEnabled(partition = 'default'): boolean {
    return this.policiesByPartition.get(partition) ?? false;
  }

  public setBlockThirdParty(enabled: boolean, partition = 'default'): void {
    this.policiesByPartition.set(partition, enabled);
  }

  /**
   * Applies the cookie policy to an Electron session.
   * Intercepts webRequest headers to drop 3rd-party cookie sets and transmissions without retroactively deleting stored cookies.
   */
  public attachToSession(session: Session, partition = 'default'): void {
    if (!session?.webRequest || this.attachedSessions.has(session)) {
      return;
    }
    this.attachedSessions.add(session);
    this.partitionBySession.set(session, partition);

    // 1. Intercept incoming Set-Cookie headers on response
    session.webRequest.onHeadersReceived((details, callback) => {
      if (!this.isBlockThirdPartyEnabled(this.partitionBySession.get(session))) {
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
      if (!this.isBlockThirdPartyEnabled(this.partitionBySession.get(session))) {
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

  public detachFromSession(session: Session): void {
    if (!this.attachedSessions.has(session)) return;
    session.webRequest.onHeadersReceived(null);
    session.webRequest.onBeforeSendHeaders(null);
    this.attachedSessions.delete(session);
    this.partitionBySession.delete(session);
  }

  /**
   * Determines if a target URL is 3rd party relative to the initiator origin.
   */
  public isThirdPartyRequest(targetUrl: string, initiatorOrigin?: string): boolean {
    if (!initiatorOrigin) {
      return false; // Direct navigation / address bar is always first party
    }

    const targetSite = this.getSchemefulSite(targetUrl);
    const initiatorSite = this.getSchemefulSite(initiatorOrigin);
    if (!targetSite || !initiatorSite) return false;
    return targetSite !== initiatorSite;
  }

  private getSchemefulSite(rawUrl: string): string | null {
    const origin = canonicalizeOrigin(rawUrl);
    if (!origin) return null;

    try {
      const parsed = new URL(origin);
      const hostname = parsed.hostname.toLowerCase();
      // Ports are origin-specific but do not distinguish schemeful sites.
      // `tldts` includes the maintained PSL, including its private section;
      // hosts without a registrable domain (IP literals, bare suffixes) use
      // their normalized host as the site key.
      const registrableDomain = getDomain(hostname, {
        allowPrivateDomains: true,
        validHosts: ['localhost'],
      });
      return `${parsed.protocol}//${registrableDomain ?? hostname}`;
    } catch {
      return null;
    }
  }
}

export const cookiePolicyService = new CookiePolicyService();

import { protocol, session, type Session } from 'electron';
import { safeAgentFailure } from './agent_failure';

export const INTERNAL_SCHEME = 'oyvyo';

export interface InternalPageDefinition {
  id: string;
  route: string; // Normalized route starting with '/' or hostname e.g. '/cert-error' or 'cert-error'
  csp: string;
  preloadPath?: string;
  allowedPreloadApi?: string[];
  allowExternalNavigation?: boolean;
  renderHtml: (params: Record<string, string>) => string;
}

export interface RouteRegistryOptions {
  allowLateRegistration?: boolean;
}

class InternalPageRegistry {
  private pages = new Map<string, InternalPageDefinition>();
  private isSchemeRegistered = false;
  private isProtocolHandled = false;
  private isDefaultProtocolHandled = false;
  private initializedSessions = new WeakSet<Session>();
  private allowLateRegistration = false;

  public static readonly DEFAULT_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; script-src 'self'; connect-src 'none'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none';";

  /**
   * Registers the custom scheme as privileged with Electron.
   * MUST be called before app is ready.
   */
  public registerPrivilegedSchemes(): boolean {
    if (this.isSchemeRegistered) return true;
    try {
      protocol.registerSchemesAsPrivileged([
        {
          scheme: INTERNAL_SCHEME,
          privileges: {
            standard: true,
            secure: true,
            allowServiceWorkers: false,
            supportFetchAPI: true,
            corsEnabled: false,
            stream: true,
          },
        },
      ]);
      this.isSchemeRegistered = true;
      return true;
    } catch (error) {
      console.error('[InternalPageRegistry] Failed to register privileged scheme:', safeAgentFailure(error));
      return false;
    }
  }

  public setAllowLateRegistration(allow: boolean): void {
    this.allowLateRegistration = allow;
  }

  /**
   * Registers a page definition in the closed route registry.
   */
  public registerPage(page: InternalPageDefinition): void {
    if (!this.allowLateRegistration && this.isProtocolHandled) {
      throw new Error(`Cannot register page '${page.id}' after protocol handlers have been initialized.`);
    }

    const normalizedRoute = this.normalizeRoute(page.route);
    if (this.pages.has(normalizedRoute)) {
      throw new Error(`Route '${normalizedRoute}' is already registered by page '${this.pages.get(normalizedRoute)?.id}'.`);
    }

    this.pages.set(normalizedRoute, {
      ...page,
      route: normalizedRoute,
      csp: page.csp || InternalPageRegistry.DEFAULT_CSP,
    });
  }

  public getPage(route: string): InternalPageDefinition | undefined {
    return this.pages.get(this.normalizeRoute(route));
  }

  public getPageById(id: string): InternalPageDefinition | undefined {
    for (const page of this.pages.values()) {
      if (page.id === id) return page;
    }
    return undefined;
  }

  public listPages(): InternalPageDefinition[] {
    return Array.from(this.pages.values());
  }

  public normalizeRoute(rawRoute: string): string {
    let clean = rawRoute.trim().toLowerCase();
    if (clean.startsWith(`${INTERNAL_SCHEME}://`)) {
      clean = clean.slice(`${INTERNAL_SCHEME}://`.length);
    }
    // Remove leading slash if any for consistency
    clean = clean.replace(/^\/+/, '');
    // Take pathname before query params
    const questionIndex = clean.indexOf('?');
    if (questionIndex !== -1) {
      clean = clean.slice(0, questionIndex);
    }
    const hashIndex = clean.indexOf('#');
    if (hashIndex !== -1) {
      clean = clean.slice(0, hashIndex);
    }
    return clean.replace(/\/+$/, '');
  }

  /**
   * Validates a URL for path traversal attacks or invalid schemes.
   */
  public isPathTraversal(rawUrl: string): boolean {
    try {
      const decoded = decodeURIComponent(rawUrl);
      if (
        decoded.includes('..') ||
        rawUrl.includes('%2e%2e') ||
        rawUrl.includes('%2E%2E') ||
        decoded.includes('\\') ||
        decoded.includes('\0')
      ) {
        return true;
      }
      return false;
    } catch {
      return true; // Malformed percent-encoding is rejected
    }
  }

  /**
   * Handles an incoming request to the internal scheme.
   */
  public handleRequest(requestUrl: string): Response {
    if (this.isPathTraversal(requestUrl)) {
      return new Response('400 Bad Request: Path traversal or invalid characters detected.', {
        status: 400,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Security-Policy': InternalPageRegistry.DEFAULT_CSP,
          'X-Frame-Options': 'DENY',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    try {
      const parsedUrl = new URL(requestUrl);
      if (parsedUrl.protocol !== `${INTERNAL_SCHEME}:`) {
        return new Response('400 Bad Request: Invalid scheme.', {
          status: 400,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      // Combine host and pathname to find route
      // e.g. oyvyo://cert-error -> host: 'cert-error', pathname: ''
      // or oyvyo://pages/newtab -> host: 'pages', pathname: '/newtab' -> 'pages/newtab'
      let routePath = parsedUrl.host + parsedUrl.pathname;
      routePath = this.normalizeRoute(routePath);

      const page = this.pages.get(routePath);
      if (!page) {
        return new Response(`404 Not Found: Unknown internal route '${routePath}'.`, {
          status: 404,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Security-Policy': InternalPageRegistry.DEFAULT_CSP,
            'X-Frame-Options': 'DENY',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      const params: Record<string, string> = {};
      parsedUrl.searchParams.forEach((val, key) => {
        params[key] = val;
      });

      const html = page.renderHtml(params);
      return new Response(html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': page.csp,
          'X-Frame-Options': 'DENY',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      return new Response('500 Internal Error', {
        status: 500,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  }

  /**
   * Initializes protocol handlers with Electron.
   */
  public initializeProtocolHandler(targetSession?: Session): void {
    const defaultSession = !targetSession || targetSession === session?.defaultSession;
    if (defaultSession ? this.isDefaultProtocolHandled : this.initializedSessions.has(targetSession!)) return;
    const previouslyHandled = this.isProtocolHandled;
    this.isProtocolHandled = true;
    try {
      const protocolHandler = targetSession ? targetSession.protocol : protocol;
      if (!protocolHandler || typeof protocolHandler.handle !== 'function') throw new Error('Internal protocol handler unavailable');
      protocolHandler.handle(INTERNAL_SCHEME, async (request) => {
        return this.handleRequest(request.url);
      });
      if (targetSession) this.initializedSessions.add(targetSession);
      if (defaultSession) this.isDefaultProtocolHandled = true;
    } catch (error) {
      this.isProtocolHandled = previouslyHandled;
      console.error('[InternalPageRegistry] Failed to initialize protocol handler:', safeAgentFailure(error));
    }
  }

  public reset(): void {
    this.pages.clear();
    this.isProtocolHandled = false;
    this.isDefaultProtocolHandled = false;
    this.initializedSessions = new WeakSet<Session>();
    this.allowLateRegistration = false;
  }
}

export const internalPageRegistry = new InternalPageRegistry();

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { internalPageRegistry, INTERNAL_SCHEME } from '../security/internal_page_registry';
import { registerBuiltInPages } from '../security/tls_handler';

describe('Internal Page Registry & Security Policies', () => {
  beforeEach(() => {
    internalPageRegistry.reset();
  });

  it('does not write private exception details when an internal protocol handler fails', () => {
    const marker = 'SYNTHETIC_PRIVATE_HANDLER_947';
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      internalPageRegistry.initializeProtocolHandler({ protocol: { handle: () => { throw new Error(marker); } } } as any);
      expect(error).toHaveBeenCalledOnce();
      expect(JSON.stringify(error.mock.calls)).not.toContain(marker);
      expect(error.mock.calls[0][1]).toMatchObject({ code: 'operation_failed', name: 'Error' });
    } finally { error.mockRestore(); }
  });

  it('allows protocol initialization to be retried after a failed first registration', () => {
    const handle = vi.fn().mockImplementationOnce(() => { throw new Error('synthetic failure'); });
    const session = { protocol: { handle } } as any;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      internalPageRegistry.initializeProtocolHandler(session);
      internalPageRegistry.registerPage({ id: 'retry', route: 'retry', csp: "default-src 'none'", renderHtml: () => 'ok' });
      internalPageRegistry.initializeProtocolHandler(session);
      internalPageRegistry.initializeProtocolHandler(session);
      expect(handle).toHaveBeenCalledTimes(2);
      expect(() => internalPageRegistry.registerPage({ id: 'late', route: 'late', csp: '', renderHtml: () => '' })).toThrow(/Cannot register page/);
    } finally { error.mockRestore(); }
  });

  describe('Route Registration & Path Traversal Rejection', () => {
    it('serves known registered routes with declared CSP and HTML', () => {
      internalPageRegistry.registerPage({
        id: 'test-page',
        route: 'test',
        csp: "default-src 'none'; script-src 'self';",
        renderHtml: (params) => `<h1>Test ${params.name || 'Default'}</h1>`,
      });

      const response = internalPageRegistry.handleRequest(`${INTERNAL_SCHEME}://test?name=Oyvyo`);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toContain('text/html');
      expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'none'; script-src 'self';");
      expect(response.headers.get('X-Frame-Options')).toBe('DENY');
    });

    it('returns 404 for unregistered / unknown routes', () => {
      const response = internalPageRegistry.handleRequest(`${INTERNAL_SCHEME}://unknown-route`);
      expect(response.status).toBe(404);
    });

    it('rejects path traversal attempts (.. and percent-encoded)', () => {
      internalPageRegistry.registerPage({
        id: 'dummy',
        route: 'dummy',
        csp: "default-src 'none';",
        renderHtml: () => '<div>dummy</div>',
      });

      const traversalUrls = [
        `${INTERNAL_SCHEME}://dummy/../../../etc/passwd`,
        `${INTERNAL_SCHEME}://dummy/..%2f..%2fetc%2fpasswd`,
        `${INTERNAL_SCHEME}://dummy/%2e%2e/%2e%2e/file`,
        `${INTERNAL_SCHEME}://dummy/..\\..\\windows\\win.ini`,
        `${INTERNAL_SCHEME}://dummy/\0/nullbyte`,
      ];

      for (const url of traversalUrls) {
        const response = internalPageRegistry.handleRequest(url);
        expect(response.status).toBe(400);
      }
    });

    it('rejects duplicate route registration', () => {
      internalPageRegistry.registerPage({
        id: 'page-1',
        route: 'custom',
        csp: "default-src 'none';",
        renderHtml: () => '<p>1</p>',
      });

      expect(() => {
        internalPageRegistry.registerPage({
          id: 'page-2',
          route: 'custom',
          csp: "default-src 'none';",
          renderHtml: () => '<p>2</p>',
        });
      }).toThrow(/already registered/);
    });

    it('rejects late registration after protocol handler is initialized', () => {
      internalPageRegistry.initializeProtocolHandler({ protocol: { handle: vi.fn() } } as any);
      expect(() => {
        internalPageRegistry.registerPage({
          id: 'late-page',
          route: 'late',
          csp: "default-src 'none';",
          renderHtml: () => '<p>Late</p>',
        });
      }).toThrow(/Cannot register page/);
    });

    it('registers the internal scheme independently on each supplied profile session', async () => {
      internalPageRegistry.registerPage({
        id: 'profile-newtab',
        route: 'newtab',
        csp: "default-src 'none';",
        renderHtml: () => '<h1>Oyvyo</h1>',
      });
      const firstHandle = vi.fn();
      const secondHandle = vi.fn();
      const firstSession = { protocol: { handle: firstHandle } } as any;
      const secondSession = { protocol: { handle: secondHandle } } as any;

      internalPageRegistry.initializeProtocolHandler(firstSession);
      internalPageRegistry.initializeProtocolHandler(firstSession);
      internalPageRegistry.initializeProtocolHandler(secondSession);

      expect(firstHandle).toHaveBeenCalledOnce();
      expect(secondHandle).toHaveBeenCalledOnce();
      const handler = firstHandle.mock.calls[0][1];
      const response = await handler({ url: 'oyvyo://newtab/' });
      expect(response.status).toBe(200);
      expect(await response.text()).toContain('<h1>Oyvyo</h1>');
    });
  });

  describe('Built-in Conformance Pages (New Tab & Reader Mode)', () => {
    it('provides conformance fixtures for newtab and reader mode without parallel schemes', () => {
      registerBuiltInPages();

      const newtab = internalPageRegistry.getPageById('newtab');
      expect(newtab).toBeDefined();
      expect(newtab?.route).toBe('newtab');

      const reader = internalPageRegistry.getPageById('reader');
      expect(reader).toBeDefined();
      expect(reader?.route).toBe('reader');

      // Test newtab request
      const newtabResp = internalPageRegistry.handleRequest(`${INTERNAL_SCHEME}://newtab`);
      expect(newtabResp.status).toBe(200);

      // Test reader mode request
      const readerResp = internalPageRegistry.handleRequest(`${INTERNAL_SCHEME}://reader?title=Artigo&content=Texto`);
      expect(readerResp.status).toBe(200);
    });
  });
});

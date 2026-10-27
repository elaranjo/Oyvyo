import { describe, it, expect } from 'vitest';
import { sanitizeTlsDiagnostics, registerCertificateErrorPage } from '../security/tls_handler';
import { internalPageRegistry, INTERNAL_SCHEME } from '../security/internal_page_registry';

describe('TLS Diagnostics and Certificate Error Handling', () => {
  it('sanitizes URLs containing credentials, tokens, query strings, and fragments', () => {
    const rawUrl = 'https://admin:supersecret@expired.badssl.com:8443/api/v1/user?token=secret123&session=abc#fragment';
    const rawError = 'net::ERR_CERT_DATE_INVALID';

    const sanitized = sanitizeTlsDiagnostics(rawUrl, rawError);

    expect(sanitized.host).toBe('expired.badssl.com');
    expect(sanitized.errorCategory).toBe('CERT_DATE_INVALID');
    expect(sanitized.sanitizedUrl).toBe('https://expired.badssl.com:8443/');
    expect(sanitized.sanitizedUrl).not.toContain('admin');
    expect(sanitized.sanitizedUrl).not.toContain('supersecret');
    expect(sanitized.sanitizedUrl).not.toContain('secret123');
    expect(sanitized.sanitizedUrl).not.toContain('fragment');
    expect(sanitized.sanitizedUrl).not.toContain('api/v1');
  });

  it('correctly maps various certificate error codes', () => {
    expect(sanitizeTlsDiagnostics('https://self-signed.badssl.com/', 'ERR_CERT_AUTHORITY_INVALID').errorCategory).toBe('CERT_AUTHORITY_INVALID');
    expect(sanitizeTlsDiagnostics('https://wrong.host.badssl.com/', 'ERR_CERT_COMMON_NAME_INVALID').errorCategory).toBe('CERT_COMMON_NAME_INVALID');
    expect(sanitizeTlsDiagnostics('https://revoked.badssl.com/', 'ERR_CERT_REVOKED').errorCategory).toBe('CERT_REVOKED');
  });

  it('renders a safe certificate error page without executing untrusted script or loading remote content', () => {
    internalPageRegistry.reset();
    registerCertificateErrorPage();

    const response = internalPageRegistry.handleRequest(
      `${INTERNAL_SCHEME}://cert-error?host=untrusted-site.com&error=CERT_AUTHORITY_INVALID`
    );

    expect(response.status).toBe(200);
    const htmlPromise = response.text();
    return htmlPromise.then((html) => {
      expect(html).toContain('untrusted-site.com');
      expect(html).toContain('CERT_AUTHORITY_INVALID');
      expect(html).toContain('Sua conexão não é privada');
      // Verify no external script tags
      expect(html).not.toMatch(/<script\s+src/i);
    });
  });

  it('escapes malicious XSS payloads in host and error query params', async () => {
    internalPageRegistry.reset();
    registerCertificateErrorPage();

    const maliciousHost = '<script>alert(1)</script>';
    const maliciousError = '"><img src=x onerror=alert(1)>';

    const response = internalPageRegistry.handleRequest(
      `${INTERNAL_SCHEME}://cert-error?host=${encodeURIComponent(maliciousHost)}&error=${encodeURIComponent(maliciousError)}`
    );

    const html = await response.text();
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});

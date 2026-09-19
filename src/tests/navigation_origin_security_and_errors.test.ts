import { describe, it, expect } from 'vitest';
import { classifyOriginSecurity, formatDisplayUrl } from '../navigation/origin_security';
import {
  registerNavigationErrorPage,
  renderNetErrorHtml,
  storeNavigationError,
  getNavigationErrorByToken,
} from '../navigation/error_page';
import { internalPageRegistry } from '../security/internal_page_registry';

describe('Navigation Origin Security and Error Pages (Tasks 6.1, 6.2, 6.3, 6.4, 6.5)', () => {
  it('formats display URLs without trailing slashes and clean hosts', () => {
    expect(formatDisplayUrl('https://example.com/').displayUrl).toBe('example.com');
    expect(formatDisplayUrl('https://example.com/path?q=1').displayUrl).toBe('example.com/path?q=1');
    expect(formatDisplayUrl('http://localhost:3000/app').displayUrl).toBe('localhost:3000/app');
  });

  it('classifies HTTPS as secure-web, HTTP as insecure-web, aether as internal', () => {
    const secure = classifyOriginSecurity('https://google.com');
    expect(secure.originKind).toBe('secure-web');
    expect(secure.securityState).toBe('secure');

    const insecure = classifyOriginSecurity('http://insecure.example.com');
    expect(insecure.originKind).toBe('insecure-web');
    expect(insecure.securityState).toBe('insecure');

    const internal = classifyOriginSecurity('aether://settings');
    expect(internal.originKind).toBe('internal');
    expect(internal.securityState).toBe('internal');

    const file = classifyOriginSecurity('file:///Users/doc.pdf');
    expect(file.originKind).toBe('file');
    expect(file.securityState).toBe('warning');
  });

  it('classifies HTTPS with TLS cert errors as dangerous', () => {
    const certError = {
      errorCode: -200,
      errorDescription: 'ERR_CERT_AUTHORITY_INVALID',
      url: 'https://self-signed.badssl.com',
      host: 'self-signed.badssl.com',
    };
    const res = classifyOriginSecurity('https://self-signed.badssl.com', certError);
    expect(res.originKind).toBe('secure-web');
    expect(res.securityState).toBe('dangerous');
  });

  it('registers net-error internal page descriptor in internalPageRegistry', () => {
    registerNavigationErrorPage();
    const page = internalPageRegistry.getPage('net-error');
    expect(page).toBeDefined();
    expect(page?.id).toBe('net-error');
  });

  it('stores and retrieves navigation error tokens for reliable retries', () => {
    const token = storeNavigationError({
      tabId: 'tab-99',
      attemptedUrl: 'https://offline-test.com',
      errorCategory: 'offline',
      errorCode: -106,
      errorDescription: 'ERR_INTERNET_DISCONNECTED',
    });

    expect(token).toBeDefined();
    expect(token.startsWith('err-')).toBe(true);

    const record = getNavigationErrorByToken(token);
    expect(record).toBeDefined();
    expect(record?.attemptedUrl).toBe('https://offline-test.com');
    expect(record?.errorCategory).toBe('offline');
  });

  it('renders helpful, accessible net-error HTML', () => {
    const html = renderNetErrorHtml({
      url: encodeURIComponent('https://dns-fail.example'),
      category: 'dns',
      desc: encodeURIComponent('ERR_NAME_NOT_RESOLVED'),
    });

    expect(html).toContain('Não foi possível encontrar o endereço do servidor');
    expect(html).toContain('dns-fail.example');
    expect(html).toContain('Tentar novamente');
  });
});

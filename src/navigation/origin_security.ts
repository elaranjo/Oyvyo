import type { CertErrorDetails, OriginKind, SecurityState } from './types';

export interface OriginSecurityResult {
  originKind: OriginKind;
  securityState: SecurityState;
  displayUrl: string;
  host: string;
}

/**
 * Strips scheme (https://, http://) from URL for clean display in omnibox when appropriate,
 * but keeps pathname/query.
 */
export function formatDisplayUrl(url: string): { displayUrl: string; host: string } {
  if (!url) return { displayUrl: '', host: '' };
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      const host = parsed.host;
      const pathAndQuery = parsed.pathname === '/' && !parsed.search && !parsed.hash
        ? ''
        : `${parsed.pathname}${parsed.search}${parsed.hash}`;
      return {
        displayUrl: `${host}${pathAndQuery}`,
        host,
      };
    }
    return { displayUrl: url, host: parsed.host || parsed.protocol };
  } catch {
    return { displayUrl: url, host: '' };
  }
}

/**
 * Classifies the origin kind and security state for a given URL and optional certificate error.
 */
export function classifyOriginSecurity(url: string, certError?: CertErrorDetails): OriginSecurityResult {
  const { displayUrl, host } = formatDisplayUrl(url);

  if (!url) {
    return {
      originKind: 'insecure-web',
      securityState: 'insecure',
      displayUrl: '',
      host: '',
    };
  }

  // Cert error takes highest precedence -> dangerous
  if (certError) {
    return {
      originKind: 'secure-web',
      securityState: 'dangerous',
      displayUrl,
      host,
    };
  }

  let protocol = '';
  try {
    const parsed = new URL(url);
    protocol = parsed.protocol.toLowerCase();
  } catch {
    return {
      originKind: 'blocked',
      securityState: 'dangerous',
      displayUrl,
      host,
    };
  }

  if (protocol === 'https:') {
    return {
      originKind: 'secure-web',
      securityState: 'secure',
      displayUrl,
      host,
    };
  }

  if (protocol === 'http:') {
    return {
      originKind: 'insecure-web',
      securityState: 'insecure',
      displayUrl,
      host,
    };
  }

  if (protocol === 'aether:' || protocol === 'about:') {
    return {
      originKind: 'internal',
      securityState: 'internal',
      displayUrl,
      host,
    };
  }

  if (protocol === 'file:') {
    return {
      originKind: 'file',
      securityState: 'warning',
      displayUrl,
      host,
    };
  }

  return {
    originKind: 'blocked',
    securityState: 'dangerous',
    displayUrl,
    host,
  };
}

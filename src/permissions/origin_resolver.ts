import { URL } from 'url';

const INSECURE_SCHEMES = new Set(['data:', 'blob:', 'javascript:', 'about:', 'file:']);

/**
 * Normalizes and extracts a canonical Origin string from a URL or raw origin.
 * Returns null if the origin is opaque (e.g. 'null', 'data:'), uses an unsupported scheme,
 * or cannot be strictly parsed.
 *
 * Output format is strictly: `${protocol}//${hostname}${optionalNonDefaultPort}`
 */
export function canonicalizeOrigin(rawUrlOrOrigin: string): string | null {
  if (!rawUrlOrOrigin || typeof rawUrlOrOrigin !== 'string') {
    return null;
  }

  const trimmed = rawUrlOrOrigin.trim();
  if (
    trimmed === '' ||
    trimmed === 'null' ||
    trimmed === 'about:blank' ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('file:')
  ) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();

    if (INSECURE_SCHEMES.has(protocol)) {
      return null;
    }

    // Only allow http, https, ws, wss, and custom aether scheme
    if (!['http:', 'https:', 'ws:', 'wss:', 'aether:'].includes(protocol)) {
      return null;
    }

    if (protocol === 'aether:') {
      const host = parsed.hostname.toLowerCase();
      if (!host) return 'aether://app';
      return `aether://${host}`;
    }

    const hostname = parsed.hostname.toLowerCase();
    if (!hostname) {
      return null;
    }

    const port = parsed.port;
    const isDefaultPort =
      (protocol === 'https:' && (port === '' || port === '443')) ||
      (protocol === 'http:' && (port === '' || port === '80')) ||
      (protocol === 'wss:' && (port === '' || port === '443')) ||
      (protocol === 'ws:' && (port === '' || port === '80'));

    const normalizedPort = isDefaultPort || !port ? '' : `:${port}`;
    return `${protocol}//${hostname}${normalizedPort}`;
  } catch {
    return null;
  }
}

/**
 * Checks whether an origin qualifies as a Secure Context according to W3C / Chromium specs.
 * Secure contexts include HTTPS, WSS, localhost (IPv4/IPv6), and internal aether schemes.
 */
export function isSecureContext(origin: string): boolean {
  const canonical = canonicalizeOrigin(origin);
  if (!canonical) return false;

  try {
    const parsed = new URL(canonical);
    if (parsed.protocol === 'https:' || parsed.protocol === 'wss:' || parsed.protocol === 'aether:') {
      return true;
    }

    if (parsed.protocol === 'http:' || parsed.protocol === 'ws:') {
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '[::1]' ||
        host.endsWith('.localhost')
      );
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Validates a partition string.
 * Must be 'default', 'persist:profile-<id>', or 'private:<sessionId>'.
 */
export function validatePartition(partition: string): boolean {
  if (!partition || typeof partition !== 'string') return false;
  if (partition === 'default') return true;
  if (/^persist:profile-[a-zA-Z0-9_-]+$/.test(partition)) return true;
  if (/^private:[a-zA-Z0-9_-]+$/.test(partition)) return true;
  if (partition === 'private-session' || partition === 'private') return true;
  return false;
}

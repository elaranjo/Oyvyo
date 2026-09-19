const SENSITIVE_QUERY_PARAMS = new Set([
  'access_token',
  'token',
  'auth',
  'key',
  'api_key',
  'apikey',
  'secret',
  'password',
  'passwd',
  'session_id',
  'sessionid',
  'jwt',
  'code',
  'state',
  'refresh_token',
  'auth_token',
  'id_token',
  'client_secret',
  'signature',
  'sig',
]);

const EXCLUDED_SCHEMES = new Set([
  'aether:',
  'chrome:',
  'devtools:',
  'about:',
  'file:',
  'data:',
  'javascript:',
  'blob:',
  'view-source:',
]);

export interface SanitizationOptions {
  stripFragment?: boolean;
  stripSensitiveParams?: boolean;
}

/**
 * Canonicalizes and sanitizes a URL for history, snapshots, and imports.
 * - Strips userinfo (username/password in URL).
 * - Strips sensitive query parameters (tokens, keys, secrets).
 * - Optionally strips fragment identifiers.
 * - Normalizes scheme and hostname to lowercase.
 * Returns null if URL is malformed or uses an invalid scheme.
 */
export function canonicalizeUrl(
  rawUrl: unknown,
  options: SanitizationOptions = { stripFragment: true, stripSensitiveParams: true }
): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return null;
  }

  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);

    // Exclude invalid/non-web schemes
    if (!parsed.protocol || !['http:', 'https:'].includes(parsed.protocol.toLowerCase())) {
      return null;
    }

    // Strip userinfo
    parsed.username = '';
    parsed.password = '';

    // Strip sensitive query parameters if enabled
    if (options.stripSensitiveParams !== false && parsed.search) {
      const searchParams = new URLSearchParams(parsed.search);
      const keysToDelete: string[] = [];

      for (const key of searchParams.keys()) {
        if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
          keysToDelete.push(key);
        }
      }

      for (const key of keysToDelete) {
        searchParams.delete(key);
      }

      parsed.search = searchParams.toString();
    }

    // Strip fragment if requested
    if (options.stripFragment !== false) {
      parsed.hash = '';
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Checks if a given URL and partition are eligible for history recording.
 * Rejects private partitions, internal/error schemes, and invalid URLs.
 */
export function isEligibleForHistory(url: unknown, partition?: string): boolean {
  if (typeof url !== 'string' || !url.trim()) {
    return false;
  }

  // Reject private partitions
  if (partition && (partition.startsWith('private') || partition.includes('persist:private'))) {
    return false;
  }

  const trimmed = url.trim().toLowerCase();

  // Reject internal or blank URLs directly
  if (
    trimmed === 'about:blank' ||
    trimmed === 'about:srcdoc' ||
    trimmed.startsWith('about:') ||
    trimmed.startsWith('aether:') ||
    trimmed.startsWith('chrome:') ||
    trimmed.startsWith('devtools:') ||
    trimmed.startsWith('file:') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('blob:')
  ) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return false;
    }
    // Reject localhost error pages if any
    if (parsed.hostname === 'localhost' && parsed.pathname.includes('/error')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Extracts canonical origin string from a URL.
 */
export function extractOrigin(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (['http:', 'https:'].includes(parsed.protocol)) {
      return parsed.origin;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

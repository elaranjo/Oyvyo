/**
 * Canonicalizes a URL for bookmark indexing, search and deduplication.
 * Safe host/scheme casing and default port normalization while preserving path, query, and fragment semantics.
 */
export function canonicalizeBookmarkUrl(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);

    // Normalize protocol
    const protocol = parsed.protocol.toLowerCase();
    if (!['http:', 'https:', 'aether:', 'file:', 'chrome:', 'about:'].includes(protocol)) {
      // Disallow dangerous or unsupported schemes like javascript: or data: in bookmarks
      return null;
    }

    // Lowercase host
    const host = parsed.hostname.toLowerCase();

    // Normalize default ports
    let port = parsed.port;
    if ((protocol === 'http:' && port === '80') || (protocol === 'https:' && port === '443')) {
      port = '';
    }

    // Pathname normalization
    let pathname = parsed.pathname || '/';
    if (pathname !== '/' && pathname.endsWith('/')) {
      // Keep single slash or remove trailing slash for normalization consistency
      pathname = pathname.replace(/\/+$/, '');
    }

    // Reconstruct
    const portPart = port ? `:${port}` : '';
    const hostPart = parsed.host ? `${host}${portPart}` : '';
    const searchPart = parsed.search; // preserves queries
    const hashPart = parsed.hash; // preserves fragments

    if (protocol === 'aether:') {
      return `aether://${parsed.host || parsed.pathname.replace(/^\/+/, '')}`;
    }

    if (protocol === 'about:') {
      return `about:${parsed.pathname}`;
    }

    if (protocol === 'file:') {
      return `file://${pathname}`;
    }

    return `${protocol}//${hostPart}${pathname}${searchPart}${hashPart}`;
  } catch {
    return null;
  }
}

/**
 * Checks if two bookmark URLs are equivalent under canonicalization rules.
 */
export function areBookmarkUrlsEquivalent(urlA: string, urlB: string): boolean {
  const canonA = canonicalizeBookmarkUrl(urlA);
  const canonB = canonicalizeBookmarkUrl(urlB);
  if (!canonA || !canonB) return false;
  return canonA === canonB;
}

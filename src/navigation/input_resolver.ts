import type { SearchProvider } from '../profiles/settings_schemas';
import type { InputResolution } from './types';

const ALLOWED_SCHEMES = new Set(['http:', 'https:', 'file:', 'oyvyo:', 'about:', 'data:']);
const BLOCKED_SCHEMES = new Set(['javascript:', 'vbscript:', 'blob:', 'chrome:', 'ftp:', 'view-source:']);

/**
 * Checks if a string looks like an IPv4 address.
 */
function isIPv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d+$/.test(p)) return false;
    const num = parseInt(p, 10);
    return num >= 0 && num <= 255 && (p === '0' || !p.startsWith('0'));
  });
}

/**
 * Checks if a string looks like an IPv6 address.
 */
function isIPv6(host: string): boolean {
  const cleanHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  return cleanHost.includes(':') && /^[0-9a-fA-F:]+$/.test(cleanHost);
}

/**
 * Checks if a string looks like a valid hostname (domain, localhost, IP).
 */
function isHostCandidate(raw: string): boolean {
  if (!raw || raw.includes(' ')) return false;

  // Strip path/query/port if present
  let hostPart = raw.split('/')[0].split('?')[0].split('#')[0];
  if (hostPart.includes('@')) {
    // Has userinfo, e.g. user@domain.com
    hostPart = hostPart.split('@')[1];
  }

  // Handle port e.g. localhost:8080 or domain.com:443
  if (hostPart.includes(':') && !hostPart.startsWith('[')) {
    const [h, port] = hostPart.split(':');
    if (/^\d+$/.test(port)) {
      hostPart = h;
    }
  }

  if (hostPart.toLowerCase() === 'localhost') return true;
  if (isIPv4(hostPart) || isIPv6(hostPart)) return true;

  // Domain syntax check (e.g. example.com, sub.domain.co.uk, xn--..., münchen.de)
  // Must have at least one dot, or be recognized as local/IP
  if (hostPart.includes('.')) {
    const parts = hostPart.split('.');
    if (parts.length >= 2) {
      const tld = parts[parts.length - 1];
      // TLD should be letters (including IDN) or digits for IP, and at least 2 chars
      if (/^[a-zA-Z\u00A0-\uFFFF]{2,}$/.test(tld) && parts.every((p) => p.length > 0)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Formats a search query using a search provider template.
 */
export function formatSearchUrl(query: string, provider?: SearchProvider): { url: string; error?: string } {
  const template = provider?.searchUrlTemplate?.trim();
  if (!template) {
    return {
      url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
    };
  }

  // Validate HTTPS
  if (!template.startsWith('https://')) {
    return {
      url: '',
      error: 'O template do motor de busca deve usar HTTPS obrigatório.',
    };
  }

  // Validate placeholder presence
  if (!template.includes('{searchTerms}') && !template.includes('%s')) {
    return {
      url: '',
      error: "O template do motor de busca deve conter o placeholder '{searchTerms}' ou '%s'.",
    };
  }

  const encoded = encodeURIComponent(query);
  const replaced = template.includes('{searchTerms}')
    ? template.replace(/\{searchTerms\}/g, encoded)
    : template.replace(/%s/g, encoded);

  return { url: replaced };
}

/** Return a non-empty URL only for resolutions that are safe to navigate to. */
export function getNavigableUrl(resolution: InputResolution): string | null {
  if (resolution.type !== 'url' && resolution.type !== 'search') return null;
  const url = resolution.resolvedUrl?.trim();
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return ALLOWED_SCHEMES.has(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * Pure input resolver for omnibox text.
 */
export function resolveOmniboxInput(input: string, searchProvider?: SearchProvider): InputResolution {
  const rawInput = input ?? '';
  const trimmed = rawInput.trim();

  if (!trimmed) {
    return {
      type: 'empty',
      rawInput,
    };
  }

  // Check for explicit scheme (e.g. http://, https://, javascript:, file:, etc.)
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/);
  if (schemeMatch) {
    const scheme = `${schemeMatch[1].toLowerCase()}:`;
    const rest = schemeMatch[2];

    // If it's a host:port pattern (e.g. localhost:3000, 127.0.0.1:8080) and not a known scheme, don't treat as scheme
    const isPortAfterColon = /^\d+(\/.*)?$/.test(rest);

    if (!isPortAfterColon || ALLOWED_SCHEMES.has(scheme) || BLOCKED_SCHEMES.has(scheme)) {
      if (BLOCKED_SCHEMES.has(scheme)) {
        return {
          type: 'blocked',
          rawInput,
          errorReason: `O esquema '${scheme}' não é permitido para navegação direta por motivos de segurança.`,
        };
      }

      if (ALLOWED_SCHEMES.has(scheme)) {
        try {
          // Validate URL parsing
          if (scheme === 'http:' || scheme === 'https:' || scheme === 'file:') {
            const parsed = new URL(trimmed);
            return {
              type: 'url',
              rawInput,
              resolvedUrl: parsed.href,
            };
          }
          return {
            type: 'url',
            rawInput,
            resolvedUrl: trimmed,
          };
        } catch {
          // If it looks like a scheme but fails URL parse and has spaces, fall through to search
          if (trimmed.includes(' ')) {
            // treat as search
          } else {
            return {
              type: 'blocked',
              rawInput,
              errorReason: `URL inválida para o esquema '${scheme}'.`,
            };
          }
        }
      } else if (!isPortAfterColon) {
        // Unknown scheme: if it doesn't contain spaces and has slashes, block it; otherwise search
        if (!trimmed.includes(' ')) {
          return {
            type: 'blocked',
            rawInput,
            errorReason: `O esquema '${scheme}' não é suportado pelo navegador.`,
          };
        }
      }
    }
  }

  // Check if it's a host candidate (domain, localhost, IP, etc.)
  if (isHostCandidate(trimmed)) {
    try {
      const candidateUrl = `https://${trimmed}`;
      const parsed = new URL(candidateUrl);
      return {
        type: 'url',
        rawInput,
        resolvedUrl: parsed.href,
      };
    } catch {
      // Fall through to search
    }
  }

  // Otherwise, treat as search query
  const searchResult = formatSearchUrl(trimmed, searchProvider);
  if (searchResult.error) {
    return {
      type: 'blocked',
      rawInput,
      searchQuery: trimmed,
      providerName: searchProvider?.name,
      errorReason: searchResult.error,
    };
  }

  return {
    type: 'search',
    rawInput,
    searchQuery: trimmed,
    resolvedUrl: searchResult.url,
    providerName: searchProvider?.name || 'Google',
  };
}

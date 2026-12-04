import { redactAgentText } from './agent_context_privacy';
export { safeErrorNameForLog } from './safe_error_name';

/**
 * Reduces a URL to a non-path web origin before it reaches application logs.
 * This deliberately drops userinfo, path, query, and fragment because OAuth
 * codes, tokens, and user identifiers may appear in any of those components.
 */
export function sanitizeUrlForLog(rawUrl: unknown, options: { privateContext?: boolean } = {}): string {
  if (options.privateContext) return '[private-url-redacted]';
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '[invalid-url-redacted]';

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '[non-web-url-redacted]';
    if (redactAgentText(parsed.hostname) !== parsed.hostname) return '[sensitive-host-redacted]';
    return `${parsed.origin}/`;
  } catch {
    return '[invalid-url-redacted]';
  }
}

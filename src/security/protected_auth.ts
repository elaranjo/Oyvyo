/**
 * Returns whether a document belongs to an authentication flow that must stay
 * outside the browser automation surface.
 */
export function isProtectedAuthUrl(urlStr: string | undefined | null): boolean {
  if (!urlStr) return false;

  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    const search = parsed.search.toLowerCase();

    const authHosts = [
      'accounts.google.com',
      'appleid.apple.com',
      'login.microsoftonline.com',
      'login.live.com',
      'github.com',
      'gitlab.com',
      'twitter.com',
      'x.com',
      'facebook.com',
      'auth0.com',
      'okta.com',
      'clerk.com',
      'supabase.co',
      'cognito',
      'auth.atlassian.com',
      'slack.com',
      'discord.com',
    ];

    const matchesRoute = (routes: string[]): boolean => routes.some((route) => {
      const normalized = route.startsWith('/') ? route : `/${route}`;
      return pathname === normalized || pathname.startsWith(`${normalized}/`);
    });

    if (authHosts.some((candidate) => host === candidate || host.endsWith(`.${candidate}`))) {
      if (host === 'github.com' || host.endsWith('.github.com') || host === 'gitlab.com' || host.endsWith('.gitlab.com')) {
        return matchesRoute(['/login', '/oauth']);
      }
      if (host === 'twitter.com' || host.endsWith('.twitter.com') || host === 'x.com' || host.endsWith('.x.com')) {
        return matchesRoute(['/oauth']);
      }
      if (host === 'facebook.com' || host.endsWith('.facebook.com')) {
        return matchesRoute(['/oauth', '/dialog']);
      }
      if (host === 'slack.com' || host.endsWith('.slack.com')) {
        return matchesRoute(['/oauth', '/signin']);
      }
      if (host === 'discord.com' || host.endsWith('.discord.com')) {
        return matchesRoute(['/oauth2']);
      }
      return true;
    }

    const segments = pathname.split('/').filter(Boolean);
    const hasSegment = (segment: string): boolean => segments.includes(segment);
    const hasSequence = (...sequence: string[]): boolean => segments.some(
      (_, index) => sequence.every((segment, offset) => segments[index + offset] === segment),
    );
    if (
      hasSegment('oauth') ||
      hasSegment('oauth2') ||
      hasSegment('authorize') ||
      hasSegment('saml') ||
      hasSegment('sso') ||
      hasSegment('signin') ||
      hasSequence('auth', 'login') ||
      hasSequence('auth', 'callback') ||
      hasSequence('auth', 'popup') ||
      hasSequence('login', 'oauth')
    ) return true;

    return (
      (search.includes('response_type=code') || search.includes('response_type=token')) &&
      search.includes('client_id=')
    );
  } catch {
    return false;
  }
}

/**
 * Google OAuth must be presented in a full browser surface.  A popup created
 * by an embedded app has no address bar and is classified by Google as an
 * embedded user-agent (`disallowed_useragent`).
 */
export function isGoogleAuthUrl(urlStr: string | undefined | null): boolean {
  if (!urlStr) return false;
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return host === 'accounts.google.com' || host.endsWith('.accounts.google.com');
  } catch {
    return false;
  }
}

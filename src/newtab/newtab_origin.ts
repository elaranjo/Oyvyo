/** The renderer bridge is valid only on the browser's exact New Tab document. */
export function isInternalNewTabUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'oyvyo:' && url.hostname === 'newtab' &&
      (url.pathname === '' || url.pathname === '/') &&
      !url.username && !url.password && !url.port;
  } catch {
    return false;
  }
}

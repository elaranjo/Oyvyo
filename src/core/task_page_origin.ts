/**
 * Returns the page origin using the same wire representation as the Rust
 * sidecar. WHATWG URL.origin returns `null` for app-owned schemes such as
 * oyvyo://newtab, while the sidecar preserves their scheme and authority.
 */
export function taskPageOrigin(url: string): string {
  const separator = url.indexOf('://');
  if (separator < 1) return '';

  const scheme = url.slice(0, separator).toLowerCase();
  const authority = url
    .slice(separator + 3)
    .split(/[/?#]/, 1)[0]
    .split('@')
    .at(-1)
    ?.toLowerCase() ?? '';

  return authority ? `${scheme}://${authority}` : '';
}

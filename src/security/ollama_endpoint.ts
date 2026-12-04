/** Same external endpoint envelope accepted by the Rust provider boundary. */
export function isValidOllamaEndpoint(value: string): boolean {
  const endpoint = value.trim();
  if (!endpoint) return true; // Settings substitute the local default.
  if (new TextEncoder().encode(endpoint).length > 2048 || [...value].some(character => {
    const code = character.codePointAt(0)!;
    return code <= 31 || (code >= 127 && code <= 159);
  }) || /[?#]/.test(endpoint)) return false;
  try {
    const url = new URL(endpoint);
    return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}

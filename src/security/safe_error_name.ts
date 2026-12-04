const safeErrorNames = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError', 'TimeoutError']);

/** Keeps only fixed built-in error categories; messages and custom names are untrusted. */
export function safeErrorNameForLog(error: unknown): string {
  try {
    return error instanceof Error && safeErrorNames.has(error.name) ? error.name : 'UnknownError';
  } catch {
    return 'UnknownError';
  }
}

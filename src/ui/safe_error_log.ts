import { safeErrorNameForLog } from '../security/safe_error_name';

/** Renderer logs are persisted by devtools/crash tooling; never attach IPC error text. */
export function logUiError(context: string, error: unknown, level: 'warn' | 'error' = 'error'): void {
  console[level](context, safeErrorNameForLog(error));
}

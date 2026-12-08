import { randomUUID } from 'node:crypto';
import type { BrowserWindow } from 'electron';

const identities = new WeakMap<BrowserWindow, string>();

export function sessionWindowId(window: BrowserWindow): string {
  const current = identities.get(window);
  if (current) return current;
  const id = randomUUID();
  identities.set(window, id);
  return id;
}

export function bindSessionWindow(window: BrowserWindow, savedId: string): void {
  identities.set(window, savedId);
}

/** Old snapshots used win-N while old closed entries used window-N. */
export function resolveLegacyClosedWindow(id: string, savedWindows: readonly { id: string }[]): string | undefined {
  const numeric = /^window-(\d+)$/.exec(id);
  if (!numeric) return id;
  const matches = savedWindows.filter(window => window.id === id || window.id === `win-${numeric[1]}`);
  return matches.length === 1 ? matches[0].id : undefined;
}

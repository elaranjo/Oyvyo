import type { Client } from 'chrome-remote-interface';

/** Capture once for a complete input sequence. Fixed-target CRI clients already
 * own their transport; the retargetable Electron adapter supplies a bound one. */
export function captureInputDomain(client: Client): Client['Input'] {
  const capture = (client as Client & { captureInputSession?: () => Client['Input'] }).captureInputSession;
  return typeof capture === 'function' ? capture.call(client) : client.Input;
}

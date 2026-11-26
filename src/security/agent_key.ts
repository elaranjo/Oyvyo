export interface AgentKeySpec { key: string; modifiers?: number; clipboard?: 'paste' | 'copy' | 'cut'; }

/** One base key, explicit CDP modifiers. File/browser shortcuts use native tools. */
export function parseAgentKey(value: string): AgentKeySpec {
  if (!value || /\p{Cc}/u.test(value)) throw new Error('Invalid keyboard payload');
  const parts = value.split('+').map(part => part.trim());
  if (parts.some(part => !part) || parts.length > 5) throw new Error('Invalid keyboard chord');
  let modifiers = 0;
  for (const part of parts.slice(0, -1)) {
    const name = part.toLowerCase();
    if (['ctrl', 'control', 'controlleft', 'controlright'].includes(name)) modifiers |= 2;
    else if (['meta', 'metaleft', 'metaright', 'cmd', 'command', 'super'].includes(name)) modifiers |= 4;
    else if (['shift', 'shiftleft', 'shiftright'].includes(name)) modifiers |= 8;
    else if (['alt', 'altleft', 'altright', 'option'].includes(name)) modifiers |= 1;
    else throw new Error('Unsupported keyboard modifier');
  }
  const original = parts[parts.length - 1];
  const named: Record<string, string> = { enter: 'Enter', return: 'Enter', tab: 'Tab', escape: 'Escape', esc: 'Escape', insert: 'Insert', delete: 'Delete', backspace: 'Backspace',
    arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', space: ' ' };
  let key = named[original.toLowerCase()] ?? (/^Key[A-Z]$/i.test(original) ? original.slice(-1).toLowerCase() : original);
  if ([...key].length !== 1 && !named[original.toLowerCase()]) throw new Error('Unsupported keyboard key');
  const allowed: Record<string, number[]> = { a: [2, 4], c: [2, 4], x: [2, 4], v: [2, 4, 10, 12], z: [2, 4, 10, 12], y: [2],
    enter: [2, 4, 8], tab: [8], insert: [2, 8], delete: [8], arrowup: [8], arrowdown: [8], arrowleft: [8], arrowright: [8], home: [2, 8], end: [2, 8] };
  if (modifiers && !allowed[key.toLowerCase()]?.includes(modifiers)) throw new Error('Unsupported keyboard shortcut');
  if (modifiers && /^[a-z]$/i.test(key)) key = modifiers & 8 ? key.toUpperCase() : key.toLowerCase();
  let clipboard: AgentKeySpec['clipboard'];
  if (((modifiers & 6) && key.toLowerCase() === 'v') || ((modifiers & 8) && key === 'Insert')) clipboard = 'paste';
  else if ((modifiers & 6) && ['c', 'insert'].includes(key.toLowerCase())) clipboard = 'copy';
  else if (((modifiers & 6) && key.toLowerCase() === 'x') || ((modifiers & 8) && key === 'Delete')) clipboard = 'cut';
  return { key, ...(modifiers ? { modifiers } : {}), ...(clipboard ? { clipboard } : {}) };
}

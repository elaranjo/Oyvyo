/** Serialized into the isolated world. Cross-origin/inaccessible focus fails closed. */
export function focusedControl(): Element | null {
  let active = document.activeElement;
  for (let depth = 0; active && depth < 24; depth++) {
    const nested: Element | null | undefined = active.shadowRoot?.activeElement ||
      (active.tagName === 'IFRAME' ? (active as HTMLIFrameElement).contentDocument?.activeElement : null);
    if (!nested) return active;
    active = nested;
  }
  return null;
}
export const FOCUSED_CONTROL_SOURCE = `(${focusedControl.toString()})`;

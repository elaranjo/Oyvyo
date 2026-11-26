import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pointerReceiverIsActionable } from '../core/exact_pointer_hit';
beforeEach(() => vi.stubGlobal('getComputedStyle', (node: { style: unknown }) => node.style));
afterEach(() => vi.unstubAllGlobals());
function fixture() {
  const root = { nodeType: 9 }, attributes: Record<string, string> = {};
  const view: any = { frameElement: null, getComputedStyle: (node: any) => node.style };
  const element: any = { isConnected: true, tagName: 'BUTTON', parentElement: null, style: { display: 'block', visibility: 'visible', opacity: '1' },
    ownerDocument: { defaultView: view }, getRootNode: () => root, matches: () => false,
    hasAttribute: (key: string) => Object.hasOwn(attributes, key), getAttribute: (key: string) => attributes[key] ?? null };
  return { element, attributes, view };
}
it('admits a connected enabled visible receiver', () => { expect(pointerReceiverIsActionable(fixture().element)).toBe(true); });
it('keeps readonly inputs clickable without reading text, values or readonly state', () => {
  const f = fixture(); f.element.tagName = 'INPUT';
  for (const key of ['value', 'innerText', 'readOnly']) Object.defineProperty(f.element, key, { get: () => { throw new Error('must not read'); } });
  expect(pointerReceiverIsActionable(f.element)).toBe(true);
});
it.each(['disabled', 'aria-disabled', 'inert', 'transparent', 'hidden', 'detached', 'no-view'])('rejects receiver %s', mode => {
  const f = fixture();
  if (mode === 'disabled') f.element.matches = () => true;
  if (mode === 'aria-disabled') f.attributes['aria-disabled'] = ' TRUE ';
  if (mode === 'inert') f.attributes.inert = '';
  if (mode === 'transparent') f.element.style.opacity = '0';
  if (mode === 'hidden') f.element.style.visibility = 'hidden';
  if (mode === 'detached') f.element.isConnected = false;
  if (mode === 'no-view') f.element.ownerDocument.defaultView = null;
  expect(pointerReceiverIsActionable(f.element)).toBe(false);
});
it.each(['disabled-parent', 'aria-disabled-parent', 'inert-parent', 'transparent-parent', 'shadow-host', 'frame-ancestor'])('rejects incompatible %s', mode => {
  const f = fixture(), parent = fixture();
  if (mode === 'shadow-host') f.element.getRootNode = () => ({ nodeType: 11, host: parent.element });
  else if (mode === 'frame-ancestor') f.view.frameElement = parent.element;
  else f.element.parentElement = parent.element;
  if (mode === 'disabled-parent') parent.element.matches = () => true;
  else if (mode === 'transparent-parent') parent.element.style.opacity = '0';
  else if (mode === 'inert-parent') parent.attributes.inert = '';
  else parent.attributes['aria-disabled'] = 'true';
  expect(pointerReceiverIsActionable(f.element, mode === 'frame-ancestor' ? [parent.element] : [])).toBe(false);
});
it('does not disable non-form descendants solely because their fieldset is disabled', () => {
  const f = fixture(), fieldset = fixture(); fieldset.element.tagName = 'FIELDSET'; fieldset.element.matches = () => true;
  f.element.tagName = 'A'; f.element.parentElement = fieldset.element;
  expect(pointerReceiverIsActionable(f.element)).toBe(true);
});
it('bounds malformed ancestor traversal instead of accepting an unresolved receiver', () => {
  const f = fixture(); f.element.parentElement = f.element; expect(pointerReceiverIsActionable(f.element)).toBe(false);
});

it('uses isolated style resolution and explicit frame ancestry instead of page window methods', () => {
  const f = fixture(), frame = fixture();
  f.view.getComputedStyle = () => { throw new Error('untrusted view method'); };
  Object.defineProperty(f.view, 'frameElement', { get: () => { throw new Error('untrusted frame getter'); } });
  expect(pointerReceiverIsActionable(f.element, [frame.element])).toBe(true);
  frame.attributes['aria-disabled'] = 'true'; expect(pointerReceiverIsActionable(f.element, [frame.element])).toBe(false);
});

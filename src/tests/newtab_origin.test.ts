import { describe, expect, it } from 'vitest';
import { isInternalNewTabUrl } from '../newtab/newtab_origin';

describe('internal New Tab bridge origin', () => {
  it('accepts only the exact internal new-tab origin and root route', () => {
    expect(isInternalNewTabUrl('oyvyo://newtab')).toBe(true);
    expect(isInternalNewTabUrl('oyvyo://newtab/')).toBe(true);
    expect(isInternalNewTabUrl('oyvyo://newtab/?source=shortcut')).toBe(true);
  });

  it('rejects websites, lookalike hosts, and non-root internal routes', () => {
    expect(isInternalNewTabUrl('https://example.com/')).toBe(false);
    expect(isInternalNewTabUrl('oyvyo://newtab.evil.test/')).toBe(false);
    expect(isInternalNewTabUrl('oyvyo://newtab/other')).toBe(false);
    expect(isInternalNewTabUrl('oyvyo://user@newtab/')).toBe(false);
    expect(isInternalNewTabUrl(undefined)).toBe(false);
  });
});

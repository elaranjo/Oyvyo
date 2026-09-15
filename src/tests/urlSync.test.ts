import { describe, expect, it } from 'vitest';
import { getActiveTabUrl, shouldSyncActiveTabUrl } from '../ui/urlSync';

describe('url synchronization', () => {
  const tabs = [
    { id: 'tab-1', url: 'https://one.example' },
    { id: 'tab-2', url: 'https://two.example' },
  ];

  it('returns the URL belonging to the active tab', () => {
    expect(getActiveTabUrl(tabs, 'tab-2')).toBe('https://two.example');
  });

  it('does not return a URL when there is no active tab or matching tab', () => {
    expect(getActiveTabUrl(tabs, null)).toBeNull();
    expect(getActiveTabUrl(tabs, 'missing')).toBeNull();
  });

  it('accepts updates only from the active tab', () => {
    expect(shouldSyncActiveTabUrl('tab-1', 'tab-1')).toBe(true);
    expect(shouldSyncActiveTabUrl('tab-2', 'tab-1')).toBe(false);
  });
});

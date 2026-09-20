import { describe, it, expect } from 'vitest';
import {
  canonicalizeBookmarkUrl,
  areBookmarkUrlsEquivalent,
} from '../bookmarks/url_canonicalizer';

describe('Bookmark URL Canonicalizer and Equivalency (Task 1.5)', () => {
  it('normalizes scheme and host casing', () => {
    expect(canonicalizeBookmarkUrl('HTTPS://EXAMPLE.COM/path')).toBe('https://example.com/path');
    expect(canonicalizeBookmarkUrl('HTTP://MySite.Org/')).toBe('http://mysite.org/');
  });

  it('removes default ports for HTTP and HTTPS', () => {
    expect(canonicalizeBookmarkUrl('https://example.com:443/docs')).toBe('https://example.com/docs');
    expect(canonicalizeBookmarkUrl('http://example.com:80/home')).toBe('http://example.com/home');
    expect(canonicalizeBookmarkUrl('https://example.com:8443/docs')).toBe('https://example.com:8443/docs');
  });

  it('preserves query parameters and fragments', () => {
    expect(canonicalizeBookmarkUrl('https://example.com/search?q=test#heading')).toBe(
      'https://example.com/search?q=test#heading'
    );
  });

  it('distinguishes different paths on the same origin', () => {
    expect(
      areBookmarkUrlsEquivalent('https://example.com/page-1', 'https://example.com/page-2')
    ).toBe(false);
  });

  it('matches equivalent URLs across trailing slash and casing', () => {
    expect(
      areBookmarkUrlsEquivalent('https://EXAMPLE.com/test/', 'https://example.com/test')
    ).toBe(true);
  });

  it('handles internal schemes safely', () => {
    expect(canonicalizeBookmarkUrl('aether://newtab')).toBe('aether://newtab');
    expect(canonicalizeBookmarkUrl('about:blank')).toBe('about:blank');
  });

  it('rejects unsafe schemes', () => {
    expect(canonicalizeBookmarkUrl('javascript:alert(1)')).toBeNull();
    expect(canonicalizeBookmarkUrl('data:text/html,<h1>hi</h1>')).toBeNull();
  });
});

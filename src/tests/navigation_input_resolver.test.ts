import { describe, it, expect } from 'vitest';
import { getNavigableUrl, resolveOmniboxInput } from '../navigation/input_resolver';
import type { SearchProvider } from '../profiles/settings_schemas';

describe('Navigation Input Resolver (Tasks 1.3, 1.4)', () => {
  const defaultProvider: SearchProvider = {
    id: 'google',
    name: 'Google',
    searchUrlTemplate: 'https://www.google.com/search?q={searchTerms}',
    isBuiltIn: true,
  };

  const duckduckgoProvider: SearchProvider = {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    searchUrlTemplate: 'https://duckduckgo.com/?q=%s',
    isBuiltIn: true,
  };

  it('handles empty and whitespace input', () => {
    expect(resolveOmniboxInput('')).toEqual({ type: 'empty', rawInput: '' });
    expect(resolveOmniboxInput('   ')).toEqual({ type: 'empty', rawInput: '   ' });
  });

  it('never produces a load target for empty, blocked, or malformed resolutions', () => {
    expect(getNavigableUrl(resolveOmniboxInput('   '))).toBeNull();
    expect(getNavigableUrl(resolveOmniboxInput('javascript:alert(1)'))).toBeNull();
    expect(getNavigableUrl({ type: 'search', rawInput: 'query', resolvedUrl: '' })).toBeNull();
    expect(getNavigableUrl({ type: 'search', rawInput: 'query', resolvedUrl: 'https://' })).toBeNull();
    expect(getNavigableUrl(resolveOmniboxInput('https://example.com'))).toBe('https://example.com/');
  });

  it('resolves explicit allowed URL schemes', () => {
    const httpRes = resolveOmniboxInput('http://example.com/test');
    expect(httpRes.type).toBe('url');
    expect(httpRes.resolvedUrl).toBe('http://example.com/test');

    const httpsRes = resolveOmniboxInput('https://github.com/oyvyo/browser');
    expect(httpsRes.type).toBe('url');
    expect(httpsRes.resolvedUrl).toBe('https://github.com/oyvyo/browser');

    const fileRes = resolveOmniboxInput('file:///tmp/doc.html');
    expect(fileRes.type).toBe('url');
    expect(fileRes.resolvedUrl).toBe('file:///tmp/doc.html');

    const internalRes = resolveOmniboxInput('oyvyo://settings');
    expect(internalRes.type).toBe('url');
    expect(internalRes.resolvedUrl).toBe('oyvyo://settings');
  });

  it('blocks dangerous and forbidden schemes', () => {
    const jsRes = resolveOmniboxInput('javascript:alert(1)');
    expect(jsRes.type).toBe('blocked');
    expect(jsRes.errorReason).toContain('javascript:');

    const vbRes = resolveOmniboxInput('vbscript:msgbox(1)');
    expect(vbRes.type).toBe('blocked');

    const blobRes = resolveOmniboxInput('blob:https://evil.com/123');
    expect(blobRes.type).toBe('blocked');
  });

  it('resolves host candidates (domains, localhost, IPs, Unicode domains)', () => {
    const domainRes = resolveOmniboxInput('example.com');
    expect(domainRes.type).toBe('url');
    expect(domainRes.resolvedUrl).toBe('https://example.com/');

    const subRes = resolveOmniboxInput('sub.example.co.uk/path?q=1');
    expect(subRes.type).toBe('url');
    expect(subRes.resolvedUrl).toBe('https://sub.example.co.uk/path?q=1');

    const localRes = resolveOmniboxInput('localhost:3000');
    expect(localRes.type).toBe('url');
    expect(localRes.resolvedUrl).toBe('https://localhost:3000/');

    const ipRes = resolveOmniboxInput('127.0.0.1:8080');
    expect(ipRes.type).toBe('url');
    expect(ipRes.resolvedUrl).toBe('https://127.0.0.1:8080/');

    const unicodeRes = resolveOmniboxInput('münchen.de');
    expect(unicodeRes.type).toBe('url');
    expect(unicodeRes.resolvedUrl).toMatch(/xn--mnchen-3ya\.de|m%C3%BCnchen\.de/);
  });

  it('resolves search queries with configured search providers', () => {
    const searchRes = resolveOmniboxInput('como fazer café', defaultProvider);
    expect(searchRes.type).toBe('search');
    expect(searchRes.searchQuery).toBe('como fazer café');
    expect(searchRes.resolvedUrl).toBe('https://www.google.com/search?q=como%20fazer%20caf%C3%A9');
    expect(searchRes.providerName).toBe('Google');

    const ddgRes = resolveOmniboxInput('rust async runtime', duckduckgoProvider);
    expect(ddgRes.type).toBe('search');
    expect(ddgRes.resolvedUrl).toBe('https://duckduckgo.com/?q=rust%20async%20runtime');
    expect(ddgRes.providerName).toBe('DuckDuckGo');
  });

  it('defensively validates search provider URL templates (rejects HTTP and missing placeholder)', () => {
    const invalidHttpProvider: SearchProvider = {
      id: 'insecure',
      name: 'Insecure Search',
      searchUrlTemplate: 'http://search.example.com/?q={searchTerms}',
    };
    const res1 = resolveOmniboxInput('test query', invalidHttpProvider);
    expect(res1.type).toBe('blocked');
    expect(res1.errorReason).toContain('HTTPS obrigatório');

    const noPlaceholderProvider: SearchProvider = {
      id: 'noplaceholder',
      name: 'Bad Search',
      searchUrlTemplate: 'https://search.example.com/search',
    };
    const res2 = resolveOmniboxInput('test query', noPlaceholderProvider);
    expect(res2.type).toBe('blocked');
    expect(res2.errorReason).toContain('placeholder');
  });
});

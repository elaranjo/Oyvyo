import { describe, expect, it } from 'vitest';
import { normalizeTabOpenIntent, TabIntentDeduper } from '../main/tab_intent';

describe('tab open intent contract', () => {
  it('sanitizes destinations and preserves foreground/background intent', () => {
    expect(normalizeTabOpenIntent({ url: 'javascript:alert(1)' }).success).toBe(false);
    expect(normalizeTabOpenIntent({ url: 'https://example.com', activation: 'background', requestId: 'r1' })).toMatchObject({
      success: true,
      intent: { url: 'https://example.com/', activation: 'background', requestId: 'r1' },
    });
  });

  it('deduplicates repeated Enter/shortcut intents for a bounded window', () => {
    let now = 100;
    const deduper = new TabIntentDeduper(50, () => now);
    deduper.set('request-1', { tabId: 'tab-1' });
    expect(deduper.get('request-1')).toEqual({ tabId: 'tab-1' });
    now = 151;
    expect(deduper.get('request-1')).toBeUndefined();
  });
});

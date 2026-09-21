import { describe, it, expect, vi, beforeEach } from 'vitest';
import { pageToolsDispatcher } from '../tools/page_tools_dispatcher';
import { findSessionManager } from '../tools/find_session';
import { zoomStore } from '../tools/zoom_store';
import { extractCanonicalOrigin, clampZoomLevel } from '../tools/types';
import { isSafeWebUrl } from '../tools/context_menu';

describe('Page Tools End-to-End Integration and Security (Task 7)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    zoomStore.clearCache();
    findSessionManager.clearAll();
    pageToolsDispatcher.setAgentStatus(false, 'USER');
  });

  it('7.1: security boundary - sanitizes adversarial URLs and forbids scheme injection', () => {
    const maliciousInputs = [
      'javascript:alert(document.cookie)',
      'data:text/html,<script>window.location="http://evil.com"</script>',
      'file:///etc/shadow',
      'vbscript:msgbox(1)',
      'blob:https://evil.com/uuid',
      'about:blank',
      'chrome://settings',
      'aether://newtab',
    ];

    for (const input of maliciousInputs) {
      expect(isSafeWebUrl(input)).toBe(false);
      expect(extractCanonicalOrigin(input)).toBeNull();
    }

    const safeInputs = [
      'https://google.com/search?q=test',
      'https://sub.domain.org/path#hash',
      'http://localhost:8080/api',
    ];

    for (const input of safeInputs) {
      expect(isSafeWebUrl(input)).toBe(true);
      expect(extractCanonicalOrigin(input)).not.toBeNull();
    }
  });

  it('7.2: zoom clamping never allows arbitrary or unsafe zoom factors', () => {
    expect(clampZoomLevel(NaN)).toBe(1.0);
    expect(clampZoomLevel(-5)).toBe(0.25);
    expect(clampZoomLevel(0)).toBe(0.25);
    expect(clampZoomLevel(0.24)).toBe(0.25);
    expect(clampZoomLevel(5.01)).toBe(5.0);
    expect(clampZoomLevel(100)).toBe(5.0);
  });
});

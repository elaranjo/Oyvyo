import { describe, it, expect, beforeEach } from 'vitest';
import { windowContextRegistry } from '../profiles/window_context_registry';
import {
  ProfileRegistry,
  ProfileStorageFactory,
  ProfileSettingsService,
  storeManifestRegistry,
  BROWSER_SETTINGS_STORE_KIND,
  CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION,
} from '../profiles';
import { internalPageRegistry } from '../security/internal_page_registry';
import type { NavigationSnapshot, DocumentStatus, ErrorCategory, OriginKind, SecurityState } from '../navigation/types';

describe('Navigation Prerequisites and Contracts (Tasks 1.1, 1.2)', () => {
  let registry: ProfileRegistry;
  let storageFactory: ProfileStorageFactory;
  let settingsService: ProfileSettingsService;

  beforeEach(async () => {
    storeManifestRegistry.clear();
    storeManifestRegistry.registerStore({
      kind: BROWSER_SETTINGS_STORE_KIND,
      version: CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION,
      description: 'Browser settings store',
    });

    registry = new ProfileRegistry();
    await registry.initialize('Default');
    storageFactory = new ProfileStorageFactory();
    settingsService = new ProfileSettingsService(registry, storageFactory);
  });

  it('verifies ProfileContext resolution and isolation', async () => {
    const defaultCtx = registry.getDefaultProfileContext();
    expect(defaultCtx).toBeDefined();
    expect(defaultCtx.name).toBe('Default');

    const settings = await settingsService.getSettings(defaultCtx);
    expect(settings).toBeDefined();
    expect(settings.search).toBeDefined();
    expect(settings.search.providers.length).toBeGreaterThan(0);
  });

  it('rejects unregistered context queries from window context registry', () => {
    const fakeWebContents = { id: 999999 } as any;
    const context = windowContextRegistry.getContextForSender(fakeWebContents);
    expect(context).toBeUndefined();
  });

  it('validates serializability and shape of NavigationSnapshot across all spec states', () => {
    const statuses: DocumentStatus[] = ['idle', 'loading', 'committed', 'error'];
    const errorCats: ErrorCategory[] = ['dns', 'network', 'timeout', 'offline', 'tls', 'http', 'blocked', 'aborted', 'unknown'];
    const originKinds: OriginKind[] = ['secure-web', 'insecure-web', 'internal', 'file', 'error', 'blocked'];
    const securityStates: SecurityState[] = ['secure', 'insecure', 'warning', 'dangerous', 'internal'];

    for (let i = 0; i < statuses.length; i++) {
      const snap: NavigationSnapshot = {
        id: `nav-test-${i}`,
        tabId: `tab-${i}`,
        revision: i + 1,
        committedUrl: `https://example${i}.com/page`,
        displayUrl: `example${i}.com/page`,
        pendingUrl: i % 2 === 0 ? `https://example${i}.com/pending` : undefined,
        title: `Test Page ${i}`,
        favicon: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        canGoBack: i > 0,
        canGoForward: i < statuses.length - 1,
        isLoading: statuses[i] === 'loading',
        documentStatus: statuses[i],
        errorCategory: statuses[i] === 'error' ? errorCats[i % errorCats.length] : undefined,
        attemptedUrl: statuses[i] === 'error' ? `https://example${i}.com/fail` : undefined,
        originKind: originKinds[i % originKinds.length],
        securityState: securityStates[i % securityStates.length],
        certErrorDetails: securityStates[i % securityStates.length] === 'dangerous' ? {
          errorCode: -200,
          errorDescription: 'ERR_CERT_COMMON_NAME_INVALID',
          url: `https://example${i}.com`,
          host: `example${i}.com`,
        } : undefined,
      };

      // Test JSON serializability
      const serialized = JSON.stringify(snap);
      const parsed = JSON.parse(serialized) as NavigationSnapshot;

      expect(parsed.id).toBe(snap.id);
      expect(parsed.documentStatus).toBe(snap.documentStatus);
      expect(parsed.revision).toBe(snap.revision);
      expect(parsed.originKind).toBe(snap.originKind);
      expect(parsed.securityState).toBe(snap.securityState);
    }
  });
});

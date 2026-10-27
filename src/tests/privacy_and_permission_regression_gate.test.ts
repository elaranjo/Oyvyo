import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventEmitter } from 'events';
import { SitePermissionBroker } from '../permissions/permission_broker';
import { SitePermissionStore } from '../permissions/permission_store';
import { SUPPORTED_CAPABILITY_MATRIX, type PermissionCapability } from '../permissions/types';
import { DataCleanerService } from '../privacy/data_cleaner';
import { DataInventoryService } from '../privacy/data_inventory';
import { PrivateWindowCoordinator } from '../security/private_window/private_window_coordinator';
import { sharedPermissionManager } from '../agents/agent_permissions';
import { windowContextRegistry } from '../profiles/window_context_registry';

class MockWebContents extends EventEmitter {
  public id: number;
  private url: string;
  private destroyed = false;

  constructor(id: number, url: string) {
    super();
    this.id = id;
    this.url = url;
  }

  public getURL(): string {
    return this.url;
  }

  public setURL(url: string): void {
    this.url = url;
  }

  public isDestroyed(): boolean {
    return this.destroyed;
  }

  public destroy(): void {
    this.destroyed = true;
    this.emit('destroyed');
  }
}

describe('Privacy and Permission Regression Gate (Group 8)', () => {
  let broker: SitePermissionBroker;
  let store: SitePermissionStore;
  let inventoryService: DataInventoryService;
  let cleanerService: DataCleanerService;
  let privateCoordinator: PrivateWindowCoordinator;

  beforeEach(() => {
    windowContextRegistry.clear();
    store = new SitePermissionStore();
    broker = new SitePermissionBroker({
      permissionStore: store,
      getTabIdForWebContents: (wc: any) => `tab-${wc.id}`,
    });
    inventoryService = new DataInventoryService();
    cleanerService = new DataCleanerService();
    privateCoordinator = new PrivateWindowCoordinator({ permissionStore: store });
  });

  describe('8.1 End-to-End Site Permissions Matrix and Decisions', () => {
    const allCapabilities = Object.keys(SUPPORTED_CAPABILITY_MATRIX) as PermissionCapability[];

    it('handles every supported capability with prompt and durable allow-always', async () => {
      for (const cap of allCapabilities) {
        const wc = new MockWebContents(100, `https://cap-test-${cap}.com`) as any;
        if (cap === 'screen-share') {
          const profile = { id: 'permission-matrix', name: 'Permission matrix', partition: 'default', isDefault: true, status: 'active' } as any;
          windowContextRegistry.bindWindow({ id: 100, webContents: wc, isDestroyed: () => false } as any, profile);
        }
        let promptEvent: any = null;
        broker.setPromptRequestedListener((ev) => {
          promptEvent = ev;
        });

        let grantedResult: boolean | null = null;
        await broker.handlePermissionRequest(
          wc,
          cap,
          (g) => { grantedResult = g; },
          { requestingUrl: `https://cap-test-${cap}.com`, userGesture: true, ...(cap === 'screen-share' ? { isMainFrame: true } : {}) },
          'default'
        );

        expect(promptEvent).not.toBeNull();
        expect(promptEvent.capability).toBe(cap);

        // Resolve allow-always
        const resolved = await broker.resolvePrompt(promptEvent.requestId, 'allow-always');
        expect(resolved).toBe(true);
        expect(grantedResult).toBe(true);

        // Verify stored
        expect(await store.getDecision('default', `https://cap-test-${cap}.com`, cap)).toBe('allow-always');
      }
    });

    it('denies unknown permission capabilities by default without prompting', async () => {
      const wc = new MockWebContents(200, 'https://test.com') as any;
      let promptFired = false;
      broker.setPromptRequestedListener(() => { promptFired = true; });

      let granted: boolean | null = null;
      await broker.handlePermissionRequest(wc, 'unknown-api-type', (g) => { granted = g; }, {}, 'default');

      expect(promptFired).toBe(false);
      expect(granted).toBe(false);
    });

    it('maintains strict isolation between site permissions and agent permissions', async () => {
      // Grant agent permission
      sharedPermissionManager.request({
        type: 'click',
        data: { x: 50, y: 50 },
      } as any);

      // Web content attempts to access microphone
      const wc = new MockWebContents(300, 'https://separate.com') as any;
      let sitePromptDispatched = false;
      broker.setPromptRequestedListener(() => { sitePromptDispatched = true; });

      let siteResult: boolean | null = null;
      await broker.handlePermissionRequest(
        wc,
        'microphone',
        (g) => { siteResult = g; },
        { requestingUrl: 'https://separate.com' },
        'default'
      );

      expect(sitePromptDispatched).toBe(true);
      expect(siteResult).toBeNull(); // Still awaiting site prompt
    });
  });

  describe('8.2 Data Cleaning and Inventory Verification', () => {
    it('executes targeted clearance while preserving application preferences', async () => {
      let cookies = [
        { name: 'session', value: '123', domain: 'news.com', path: '/', secure: true },
        { name: 'pref', value: 'dark', domain: 'blog.org', path: '/', secure: true },
      ];

      const mockSession = {
        cookies: {
          get: vi.fn(async (filter?: { url?: string }) => {
            if (filter?.url) {
              const u = new URL(filter.url);
              return cookies.filter(c => filter.url?.includes(c.domain) || u.hostname.includes(c.domain));
            }
            return cookies;
          }),
          remove: vi.fn(async (url: string, name: string) => {
            cookies = cookies.filter(c => c.name !== name);
          }),
        },
        getCacheSize: vi.fn(async () => 50000),
        clearCache: vi.fn(async () => {}),
        clearStorageData: vi.fn(async () => {}),
      } as any;


      // Clean news.com cookies
      const cleanResult = await cleanerService.clearData(mockSession, 'default', {
        origin: 'https://news.com',
        categories: ['cookies', 'cache'],
        timeframe: 'all',
        preservePreferences: true,
      });

      expect(cleanResult.preferencesPreserved).toBe(true);
      expect(cleanResult.categories.every(c => c.success)).toBe(true);

      // Re-query inventory
      const inv = await inventoryService.buildInventory(mockSession, 'default');
      expect(inv.origins.some(o => o.origin === 'https://news.com')).toBe(false);
      expect(inv.origins.some(o => o.origin === 'https://blog.org')).toBe(true);
    });
  });

  describe('8.3 Private Window Zero-Durable-Trace Lifecycle Gate', () => {
    it('guarantees zero persistent trace across permissions, downloads, and session teardown', async () => {
      const privPartition = privateCoordinator.getOrCreatePrivatePartition();

      // Set permission in private session
      await store.setDecision(privPartition, 'https://private-app.com', 'camera', 'allow-always');

      // Track private download
      privateCoordinator.registerPrivateDownload({
        id: 'dl-priv-1',
        url: 'https://private-app.com/file.zip',
        filename: 'file.zip',
        savePath: '/tmp/downloads/file.zip',
        state: 'progressing',
      });

      // Normal session has zero visibility into private decisions
      expect(await store.getDecision('default', 'https://private-app.com', 'camera')).toBeNull();

      // Download finishes
      privateCoordinator.updateDownloadState('dl-priv-1', 'completed');

      // Full teardown
      await privateCoordinator.teardownPrivateSession();

      // Verify private partition is null and cleared
      expect(privateCoordinator.getCurrentPartition()).toBeNull();
      expect(await store.getDecision(privPartition, 'https://private-app.com', 'camera')).toBeNull();

      // Subsequent private session has clean state
      const nextPartition = privateCoordinator.getOrCreatePrivatePartition();
      expect(nextPartition).not.toBe(privPartition);
      expect(await store.getDecision(nextPartition, 'https://private-app.com', 'camera')).toBeNull();
    });
  });
});

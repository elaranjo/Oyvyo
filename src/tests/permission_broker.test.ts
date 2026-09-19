import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventEmitter } from 'events';
import { SitePermissionBroker } from '../permissions/permission_broker';
import { SitePermissionStore } from '../permissions/permission_store';
import { permissionDiagnostics } from '../permissions/permission_diagnostics';
import { sharedPermissionManager } from '../agents/agent_permissions';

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

  public setURL(newUrl: string): void {
    this.url = newUrl;
  }

  public isDestroyed(): boolean {
    return this.destroyed;
  }

  public destroy(): void {
    this.destroyed = true;
    this.emit('destroyed');
  }
}

describe('SitePermissionBroker (Group 2 & 3)', () => {
  let broker: SitePermissionBroker;
  let store: SitePermissionStore;

  beforeEach(() => {
    store = new SitePermissionStore();
    broker = new SitePermissionBroker({
      permissionStore: store,
      getTabIdForWebContents: (wc: any) => `tab-${wc.id}`,
    });
    permissionDiagnostics.clearLogs();
  });

  describe('Capability routing and deny-by-default', () => {
    it('denies unknown permissions without prompting or mutating store', async () => {
      const wc = new MockWebContents(1, 'https://example.com') as any;
      let callbackResult: boolean | null = null;

      await broker.handlePermissionRequest(
        wc,
        'unknown-super-power',
        (granted) => {
          callbackResult = granted;
        },
        {},
        'default'
      );

      expect(callbackResult).toBe(false);
      const logs = permissionDiagnostics.getRecentLogs();
      expect(logs.some(l => l.decision === 'deny-unsupported')).toBe(true);
    });

    it('denies requests in insecure context for sensitive capabilities without persisting', async () => {
      const wc = new MockWebContents(2, 'http://insecure-site.com') as any;
      let callbackResult: boolean | null = null;

      await broker.handlePermissionRequest(
        wc,
        'camera',
        (granted) => {
          callbackResult = granted;
        },
        { requestingUrl: 'http://insecure-site.com' },
        'default'
      );

      expect(callbackResult).toBe(false);
      expect(await store.getDecision('default', 'http://insecure-site.com', 'camera')).toBeNull();
      const logs = permissionDiagnostics.getRecentLogs();
      expect(logs.some(l => l.decision === 'deny-invalid-context')).toBe(true);
    });

    it('denies requests lacking required user gesture', async () => {
      const wc = new MockWebContents(3, 'https://example.com') as any;
      let callbackResult: boolean | null = null;

      await broker.handlePermissionRequest(
        wc,
        'clipboard-read',
        (granted) => {
          callbackResult = granted;
        },
        { requestingUrl: 'https://example.com', userGesture: false },
        'default'
      );

      expect(callbackResult).toBe(false);
      expect(await store.getDecision('default', 'https://example.com', 'clipboard-read')).toBeNull();
      const logs = permissionDiagnostics.getRecentLogs();
      expect(logs.some(l => l.decision === 'deny-missing-gesture')).toBe(true);
    });
  });

  describe('Prompt Lifecycle & Resolution', () => {
    it('dispatches prompt event to UI and resolves with allow-always', async () => {
      const wc = new MockWebContents(4, 'https://secure-app.com') as any;
      let promptEvent: any = null;
      broker.setPromptRequestedListener((event) => {
        promptEvent = event;
      });

      let grantedResult: boolean | null = null;
      const requestPromise = broker.handlePermissionRequest(
        wc,
        'camera',
        (granted) => {
          grantedResult = granted;
        },
        { requestingUrl: 'https://secure-app.com' },
        'default'
      );

      await requestPromise;
      expect(promptEvent).not.toBeNull();
      expect(promptEvent.origin).toBe('https://secure-app.com');
      expect(promptEvent.capability).toBe('camera');

      // User resolves prompt with 'allow-always'
      const resolved = await broker.resolvePrompt(promptEvent.requestId, 'allow-always');
      expect(resolved).toBe(true);
      expect(grantedResult).toBe(true);

      // Subsequent requests to the same origin auto-grant from store
      let autoGranted: boolean | null = null;
      await broker.handlePermissionRequest(
        wc,
        'camera',
        (g) => { autoGranted = g; },
        { requestingUrl: 'https://secure-app.com' },
        'default'
      );
      expect(autoGranted).toBe(true);
    });

    it('dispatches prompt event to UI and resolves with allow-once (transient)', async () => {
      const wc = new MockWebContents(5, 'https://once-app.com') as any;
      let promptEvent: any = null;
      broker.setPromptRequestedListener((event) => {
        promptEvent = event;
      });

      let grantedResult: boolean | null = null;
      await broker.handlePermissionRequest(
        wc,
        'microphone',
        (g) => { grantedResult = g; },
        { requestingUrl: 'https://once-app.com' },
        'default'
      );

      expect(promptEvent).not.toBeNull();
      await broker.resolvePrompt(promptEvent.requestId, 'allow-once');
      expect(grantedResult).toBe(true);

      // Still granted on tab-5
      expect(await store.getDecision('default', 'https://once-app.com', 'microphone', 'tab-5')).toBe('allow-once');

      // Invalidating tab clears transient grant
      broker.invalidateRequestsForTab('tab-5');
      expect(await store.getDecision('default', 'https://once-app.com', 'microphone', 'tab-5')).toBeNull();
    });

    it('invalidates pending prompt on navigation / close, failing closed', async () => {
      const wc = new MockWebContents(6, 'https://nav-app.com') as any;
      let promptEvent: any = null;
      broker.setPromptRequestedListener((event) => {
        promptEvent = event;
      });

      let grantedResult: boolean | null = null;
      await broker.handlePermissionRequest(
        wc,
        'geolocation',
        (g) => { grantedResult = g; },
        { requestingUrl: 'https://nav-app.com' },
        'default'
      );

      expect(promptEvent).not.toBeNull();

      // Navigation occurs before user responds
      wc.emit('did-start-navigation');
      expect(grantedResult).toBe(false);

      // Stale prompt resolution attempt fails
      const resolved = await broker.resolvePrompt(promptEvent.requestId, 'allow-always');
      expect(resolved).toBe(false);
    });
  });

  describe('Agent Permissions Separation', () => {
    it('ensures granting agent capability does not grant or bypass site permission', async () => {
      // Setup an agent permission request
      const agentGranted = sharedPermissionManager.request({
        type: 'click',
        data: { x: 100, y: 100 },
      } as any);

      // Simultaneously web content requests camera
      const wc = new MockWebContents(7, 'https://agent-test.com') as any;
      let sitePromptReceived = false;
      broker.setPromptRequestedListener(() => {
        sitePromptReceived = true;
      });

      let siteGranted: boolean | null = null;
      await broker.handlePermissionRequest(
        wc,
        'camera',
        (g) => { siteGranted = g; },
        { requestingUrl: 'https://agent-test.com' },
        'default'
      );

      expect(sitePromptReceived).toBe(true);
      expect(siteGranted).toBeNull(); // Pending prompt, not authorized by agent permission
    });
  });

  describe('Redacted Diagnostics', () => {
    it('records diagnostics without coordinates, media, or sensitive query strings', async () => {
      const wc = new MockWebContents(8, 'https://bank.com/account?secret_token=12345#pwd') as any;
      await broker.handlePermissionRequest(
        wc,
        'geolocation',
        () => {},
        { requestingUrl: 'https://bank.com/account?secret_token=12345#pwd' },
        'default'
      );

      const logs = permissionDiagnostics.getRecentLogs();
      const lastLog = logs[logs.length - 1];
      expect(lastLog.origin).toBe('https://bank.com');
      expect(JSON.stringify(lastLog)).not.toContain('secret_token');
      expect(JSON.stringify(lastLog)).not.toContain('12345');
    });
  });
});

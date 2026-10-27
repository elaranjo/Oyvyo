import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventEmitter } from 'events';
import { isMacSystemPickerAvailable, SitePermissionBroker } from '../permissions/permission_broker';
import { SitePermissionStore } from '../permissions/permission_store';
import { permissionDiagnostics } from '../permissions/permission_diagnostics';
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
    windowContextRegistry.clear();
  });

  describe('display capture lifecycle', () => {
    it('enables the system picker only for macOS 15 and newer', () => {
      expect(isMacSystemPickerAvailable('darwin', '15.0.0')).toBe(true);
      expect(isMacSystemPickerAvailable('darwin', '26.6.2')).toBe(true);
      expect(isMacSystemPickerAvailable('darwin', '14.7.5')).toBe(false);
      expect(isMacSystemPickerAvailable('win32', '15.0.0')).toBe(false);
      expect(isMacSystemPickerAvailable('linux', '15.0.0')).toBe(false);
      expect(isMacSystemPickerAvailable('darwin', 'unknown')).toBe(false);
    });

    it('uses the native picker option when enabled and keeps display grants bound to an owner top-level tab', async () => {
      const wc = new MockWebContents(70, 'https://meet.example') as any;
      const profile = { id: 'display-picker', name: 'Display picker', partition: 'persist:profile-display-picker', isDefault: false, status: 'active' } as any;
      windowContextRegistry.bindWindow({ id: 70, webContents: wc, isDestroyed: () => false } as any, profile);
      await store.setDecision(profile.partition, 'https://meet.example', 'screen-share', 'allow-once', 'tab-70');

      const session: any = {
        setPermissionCheckHandler: vi.fn(),
        setPermissionRequestHandler: vi.fn(),
        setDisplayMediaRequestHandler: vi.fn(),
      };
      broker = new SitePermissionBroker({
        permissionStore: store,
        getTabIdForWebContents: () => 'tab-70',
        useSystemPicker: true,
      });
      broker.registerSessionHandlers(session, profile.partition);

      expect(session.setDisplayMediaRequestHandler).toHaveBeenCalledWith(expect.any(Function), { useSystemPicker: true });
      const check = session.setPermissionCheckHandler.mock.calls[0][0];
      expect(check(wc, 'display-capture', 'https://meet.example', { isMainFrame: true })).toBe(true);
      expect(check(wc, 'display-capture', 'https://meet.example', { isMainFrame: false })).toBe(false);

      let granted: boolean | undefined;
      await broker.handlePermissionRequest(
        wc,
        'display-capture',
        (value) => { granted = value; },
        { isMainFrame: true, requestingUrl: 'https://meet.example/call' },
        profile.partition,
      );
      expect(granted).toBe(true);

      granted = undefined;
      await broker.handlePermissionRequest(
        wc,
        'display-capture',
        (value) => { granted = value; },
        { isMainFrame: false, requestingUrl: 'https://meet.example/embed' },
        profile.partition,
      );
      expect(granted).toBe(false);

      granted = undefined;
      await broker.handlePermissionRequest(
        new MockWebContents(701, 'https://meet.example') as any,
        'display-capture',
        (value) => { granted = value; },
        { isMainFrame: true, requestingUrl: 'https://meet.example/call' },
        profile.partition,
      );
      expect(granted).toBe(false);
    });

    it('requires a registered top frame, explicit gesture, secure origin and stored grant before source selection', async () => {
      const wc = new MockWebContents(71, 'https://meet.example') as any;
      const frame: any = { isDestroyed: () => false, url: 'https://meet.example/call' };
      frame.top = frame;
      const profile = { id: 'display-test', name: 'Display test', partition: 'persist:profile-display-test', isDefault: false, status: 'active' } as any;
      windowContextRegistry.bindWindow({ id: 71, webContents: wc, isDestroyed: () => false } as any, profile);
      const source = { id: 'screen:1', name: 'Screen 1' } as any;
      const selectDisplaySource = vi.fn(async () => source);
      broker = new SitePermissionBroker({
        permissionStore: store,
        getWebContentsForFrame: () => wc,
        getTabIdForWebContents: () => 'tab-71',
        selectDisplaySource,
      });
      await store.setDecision(profile.partition, 'https://meet.example', 'screen-share', 'allow-once', 'tab-71');
      const session: any = { setPermissionCheckHandler: vi.fn(), setPermissionRequestHandler: vi.fn(), setDisplayMediaRequestHandler: vi.fn() };
      broker.registerSessionHandlers(session, profile.partition);
      const handler = session.setDisplayMediaRequestHandler.mock.calls[0][0];
      const request = { frame, userGesture: true, videoRequested: true, securityOrigin: 'https://meet.example', audioRequested: false };
      let result: any;

      await handler(request, (streams: any) => { result = streams; });

      expect(selectDisplaySource).toHaveBeenCalledOnce();
      expect(result).toEqual({ video: source });

      frame.url = 'https://meet.example/call';
      selectDisplaySource.mockImplementationOnce(async () => {
        frame.url = 'https://other.example/';
        return source;
      });
      result = 'unset';
      await handler(request, (streams: any) => { result = streams; });
      expect(result).toBeNull();
    });

    it('denies unregistered, subframe, ungestured and ungranted capture requests without opening a picker', async () => {
      const wc = new MockWebContents(72, 'https://meet.example') as any;
      const frame: any = { isDestroyed: () => false, url: 'https://meet.example/call' };
      frame.top = frame;
      const selectDisplaySource = vi.fn(async () => ({ id: 'screen:1', name: 'Screen 1' } as any));
      broker = new SitePermissionBroker({ permissionStore: store, getWebContentsForFrame: () => wc, selectDisplaySource });
      const session: any = { setPermissionCheckHandler: vi.fn(), setPermissionRequestHandler: vi.fn(), setDisplayMediaRequestHandler: vi.fn() };
      broker.registerSessionHandlers(session, 'default');
      const handler = session.setDisplayMediaRequestHandler.mock.calls[0][0];
      const run = async (request: any) => {
        let result: any = 'unset';
        await handler(request, (streams: any) => { result = streams; });
        return result;
      };
      const base = { frame, userGesture: true, videoRequested: true, securityOrigin: 'https://meet.example', audioRequested: false };

      expect(await run(base)).toBeNull();
      expect(await run({ ...base, userGesture: false })).toBeNull();
      expect(await run({ ...base, frame: { ...frame, top: frame } })).toBeNull();
      expect(selectDisplaySource).not.toHaveBeenCalled();
    });

    it('denies a granted display request if its tab navigates while permission lookup is pending', async () => {
      const wc = new MockWebContents(73, 'https://meet.example') as any;
      const profile = { id: 'display-race', name: 'Display race', partition: 'persist:profile-display-race', isDefault: false, status: 'active' } as any;
      windowContextRegistry.bindWindow({ id: 73, webContents: wc, isDestroyed: () => false } as any, profile);
      let resolveDecision: ((decision: 'allow-once' | 'allow-always' | 'deny' | null) => void) | undefined;
      vi.spyOn(store, 'getDecision').mockImplementation(() => new Promise((resolve) => { resolveDecision = resolve; }));
      let granted: boolean | undefined;

      const pending = broker.handlePermissionRequest(
        wc,
        'display-capture',
        (value) => { granted = value; },
        { isMainFrame: true, requestingUrl: 'https://meet.example/call' },
        profile.partition,
      );
      wc.setURL('https://other.example/call');
      resolveDecision?.('allow-once');
      await pending;

      expect(granted).toBe(false);
    });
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

    it('uses the effective session partition for persisted permission checks', async () => {
      const alphaSession: any = {
        setPermissionCheckHandler: vi.fn(),
        setPermissionRequestHandler: vi.fn(),
      };
      const betaSession: any = {
        setPermissionCheckHandler: vi.fn(),
        setPermissionRequestHandler: vi.fn(),
      };
      broker.registerSessionHandlers(alphaSession, 'persist:profile-alpha');
      broker.registerSessionHandlers(betaSession, 'persist:profile-beta');
      await store.setDecision('persist:profile-alpha', 'https://secure.example', 'camera', 'allow-always');
      const alphaCheck = alphaSession.setPermissionCheckHandler.mock.calls[0][0];
      const betaCheck = betaSession.setPermissionCheckHandler.mock.calls[0][0];
      const alphaWebContents = new MockWebContents(11, 'https://secure.example') as any;
      const betaWebContents = new MockWebContents(12, 'https://secure.example') as any;

      expect(alphaCheck(alphaWebContents, 'camera', 'https://secure.example', {})).toBe(true);
      expect(betaCheck(betaWebContents, 'camera', 'https://secure.example', {})).toBe(false);
      expect(betaCheck(betaWebContents, 'unknown-capability', 'https://secure.example', {})).toBe(false);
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
      expect(broker.handlePermissionCheck(wc, 'camera', 'https://secure-app.com', {}, 'default')).toBe(true);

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
      await store.revokeDecision('default', 'https://secure-app.com', 'camera');
      expect(broker.handlePermissionCheck(wc, 'camera', 'https://secure-app.com', {}, 'default')).toBe(false);

      let reprompt: any = null;
      let repromptDecision: boolean | null = null;
      broker.setPromptRequestedListener((event) => { reprompt = event; });
      await broker.handlePermissionRequest(
        wc,
        'camera',
        (granted) => { repromptDecision = granted; },
        { requestingUrl: 'https://secure-app.com' },
        'default',
      );
      expect(reprompt).not.toBeNull();
      expect(repromptDecision).toBeNull();
      await broker.resolvePrompt(reprompt.requestId, 'deny');
      expect(repromptDecision).toBe(false);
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
      let dismissedEvent: any = null;
      broker.setPromptRequestedListener((event) => {
        promptEvent = event;
      });
      broker.setPromptDismissedListener((event) => {
        dismissedEvent = event;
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
      expect(dismissedEvent).toEqual({ requestId: promptEvent.requestId, tabId: 'tab-6' });

      // Stale prompt resolution attempt fails
      const resolved = await broker.resolvePrompt(promptEvent.requestId, 'allow-always');
      expect(resolved).toBe(false);
    });
  });

  describe('Agent Permissions Separation', () => {
    it('ensures granting agent capability does not grant or bypass site permission', async () => {
      // Setup an agent permission request
      sharedPermissionManager.request({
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

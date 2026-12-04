import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { BrowserSessionRegistry } from '../security/browser_session_registry';
import { PrivateWindowCoordinator } from '../security/private_window/private_window_coordinator';
import { SitePermissionStore } from '../permissions/permission_store';
import { SitePermissionBroker } from '../permissions/permission_broker';
import { CookiePolicyService } from '../privacy/cookie_policy';
import { DownloadCoordinator } from '../downloads/download_coordinator';

vi.mock('electron', () => {
  class MockBrowserWindow {
    private static nextId = 1;
    public readonly id = MockBrowserWindow.nextId++;
    private readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>();
    public readonly shellWebContents = new EventEmitter() as EventEmitter & { isDestroyed: () => boolean };
    public webContentsIsDestroyed = false;
    public rejectWebContentsAfterClosed = false;
    private closed = false;
    private destroyed = false;
    public readonly options: unknown;

    public get webContents(): EventEmitter & { isDestroyed: () => boolean } {
      if (this.closed && this.rejectWebContentsAfterClosed) throw new Error('Object has been destroyed');
      return this.shellWebContents;
    }

    constructor(options: unknown) {
      this.options = options;
      this.shellWebContents.isDestroyed = () => this.webContentsIsDestroyed;
    }

    public on(event: string, listener: (...args: unknown[]) => void): this {
      const listeners = this.listeners.get(event) ?? [];
      listeners.push(listener);
      this.listeners.set(event, listeners);
      return this;
    }

    public emit(event: string, ...args: unknown[]): void {
      if (event === 'closed') this.closed = true;
      for (const listener of this.listeners.get(event) ?? []) listener(...args);
    }

    public isDestroyed(): boolean { return this.destroyed; }

    public close(): void {
      const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
      for (const listener of this.listeners.get('close') ?? []) listener(event);
      if (event.defaultPrevented) return;
      this.destroyed = true;
      this.emit('closed');
      this.webContentsIsDestroyed = true;
      this.shellWebContents.emit('destroyed');
    }
  }

  return {
    app: { isPackaged: false },
    BrowserWindow: MockBrowserWindow,
  };
});

describe('Private Partition Lifecycle & Security Isolation (Group 6)', () => {
  let coordinator: PrivateWindowCoordinator;
  let permissionStore: SitePermissionStore;

  beforeEach(() => {
    permissionStore = new SitePermissionStore();
    coordinator = new PrivateWindowCoordinator({
      permissionStore,
    });
  });

  it('redacts exception details from private-window lifecycle error logs', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const secret = 'SYNTHETIC_PRIVATE_URL_TOKEN_9481';
    const waitForSafeLog = async (marker: string) => {
      await vi.waitFor(() => expect(error.mock.calls.some(call => String(call[0]).includes(marker)), JSON.stringify(error.mock.calls)).toBe(true));
      expect(JSON.stringify(error.mock.calls)).not.toContain(secret);
      expect(error.mock.calls.some(call => JSON.stringify(call).includes('errorName') && JSON.stringify(call).includes('Error'))).toBe(true);
    };
    try {
      coordinator.setPrivateTabsCleanupHandler(async () => { throw new Error(`https://private.test/?token=${secret}`); });
      coordinator.setSessionRegistry(() => ({} as any));
      const closingWindow = coordinator.createPrivateWindow() as any;
      closingWindow.close();
      await waitForSafeLog('Could not prepare private window close');

      error.mockClear();
      coordinator = new PrivateWindowCoordinator({ permissionStore,
        closePrivateTabs: async () => { throw new Error(`https://private.test/?token=${secret}`); } });
      coordinator.getOrCreatePrivatePartition();
      await coordinator.teardownPrivateSession();
      await waitForSafeLog('Could not close private tabs before session cleanup');

      error.mockClear();
      const privateSession = { clearStorageData: vi.fn(async () => { throw new Error(`https://private.test/?token=${secret}`); }) } as any;
      coordinator = new PrivateWindowCoordinator({ permissionStore, resolveSession: () => privateSession });
      const partition = coordinator.getOrCreatePrivatePartition();
      coordinator.setPrivateTabsCleanupHandler(async () => true);
      const closedWindow = coordinator.createPrivateWindow() as any;
      closedWindow.emit('closed');
      closedWindow.webContentsIsDestroyed = true;
      closedWindow.shellWebContents.emit('destroyed');
      await waitForSafeLog('Private session cleanup failed');
      expect(partition).toContain('private:session-');
    } finally {
      error.mockRestore();
    }
  });

  describe('Partition Isolation and Ephemeral Lifecycle', () => {
    it('creates an ephemeral private partition separate from default partition', () => {
      const p1 = coordinator.getOrCreatePrivatePartition();
      expect(p1.startsWith('private:session-')).toBe(true);
      expect(coordinator.getCurrentPartition()).toBe(p1);
    });

    it('resolves and unregisters the private session through the session-policy registry', async () => {
      const browserSession = { clearStorageData: vi.fn(async () => undefined) } as any;
      const resolveSession = vi.fn(() => browserSession);
      const unregisterSession = vi.fn();
      const closePrivateTabs = vi.fn();
      coordinator = new PrivateWindowCoordinator({
        permissionStore,
        closePrivateTabs,
        resolveSession,
        unregisterSession,
      });

      const partition = coordinator.getOrCreatePrivatePartition();
      expect(coordinator.getPrivateSession()).toBe(browserSession);
      expect(resolveSession).toHaveBeenCalledWith(partition);

      await coordinator.teardownPrivateSession();

      expect(closePrivateTabs).toHaveBeenCalledWith('default', partition);
      expect(browserSession.clearStorageData).toHaveBeenCalledOnce();
      expect(unregisterSession).toHaveBeenCalledWith(partition, browserSession);
      expect(coordinator.getCurrentPartition()).toBeNull();
    });

    it('waits for terminal journal release before clearing and unregistering the private session',async()=>{
      const browserSession={clearStorageData:vi.fn(async()=>undefined)} as any,unregister=vi.fn();
      coordinator.setSessionRegistry(()=>browserSession,unregister);const partition=coordinator.getOrCreatePrivatePartition();
      let release!:()=>void;
      coordinator.setBeforeSessionReleaseHandler(async(profileId,value)=>{expect(profileId).toBe('default');expect(value).toBe(partition);await new Promise<void>(resolve=>{release=resolve;});});
      const cleanup=coordinator.teardownPrivateSession();await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
      expect(browserSession.clearStorageData).not.toHaveBeenCalled();expect(unregister).not.toHaveBeenCalled();expect(coordinator.getCurrentPartition()).toBe(partition);
      release();await cleanup;expect(browserSession.clearStorageData).toHaveBeenCalledOnce();expect(unregister).toHaveBeenCalledOnce();
    });
    it('keeps the private partition blocked if journal cleanup cannot be confirmed',async()=>{
      const browserSession={clearStorageData:vi.fn(async()=>undefined)} as any,unregister=vi.fn();
      coordinator.setSessionRegistry(()=>browserSession,unregister);const partition=coordinator.getOrCreatePrivatePartition();
      coordinator.setBeforeSessionReleaseHandler(async()=>{throw new Error('Controlled journal timeout');});
      await expect(coordinator.teardownPrivateSession()).rejects.toThrow('Controlled');
      expect(browserSession.clearStorageData).not.toHaveBeenCalled();expect(unregister).not.toHaveBeenCalled();expect(coordinator.getCurrentPartition()).toBe(partition);
      expect(()=>coordinator.getOrCreatePrivatePartition()).toThrow();
    });

    it('shares concurrent private teardown and permits explicit retry while retaining the blocked partition',async()=>{
      const browserSession={clearStorageData:vi.fn(async()=>undefined)} as any,closeTabs=vi.fn(async()=>true);
      coordinator.setSessionRegistry(()=>browserSession);coordinator.setPrivateTabsCleanupHandler(closeTabs);const partition=coordinator.getOrCreatePrivatePartition();
      let fail=true;let release!:()=>void;
      coordinator.setBeforeSessionReleaseHandler(async()=>{await new Promise<void>(resolve=>{release=resolve;});if(fail)throw new Error('Controlled failure');});
      const first=coordinator.teardownPrivateSession(),second=coordinator.teardownPrivateSession();expect(second).toBe(first);
      await vi.waitFor(()=>expect(release).toBeTypeOf('function'));release();await expect(first).rejects.toThrow('Controlled');
      expect(coordinator.getCurrentPartition()).toBe(partition);expect(()=>coordinator.getOrCreatePrivatePartition()).toThrow();
      fail=false;coordinator.setBeforeSessionReleaseHandler(async()=>{});await coordinator.teardownPrivateSession();
      expect(closeTabs).toHaveBeenCalledOnce();expect(browserSession.clearStorageData).toHaveBeenCalledOnce();expect(coordinator.getCurrentPartition()).toBeNull();
    });

    it('detaches real session policies when the last private window closes', async () => {
      const webRequest = {
        onHeadersReceived: vi.fn(),
        onBeforeSendHeaders: vi.fn(),
      };
      const sessionEmitter = new (await import('node:events')).EventEmitter();
      const browserSession = Object.assign(sessionEmitter, {
        webRequest,
        clearStorageData: vi.fn(async () => undefined),
        setPermissionCheckHandler: vi.fn(function (this: { permissionCheckHandler: unknown }, handler: unknown) { this.permissionCheckHandler = handler; }),
        setPermissionRequestHandler: vi.fn(function (this: { permissionRequestHandler: unknown }, handler: unknown) { this.permissionRequestHandler = handler; }),
        setDisplayMediaRequestHandler: vi.fn(function (this: { displayMediaRequestHandler: unknown }, handler: unknown) { this.displayMediaRequestHandler = handler; }),
        permissionCheckHandler: undefined as unknown,
        permissionRequestHandler: undefined as unknown,
        displayMediaRequestHandler: undefined as unknown,
      }) as any;
      const broker = new SitePermissionBroker({ permissionStore });
      const cookiePolicy = new CookiePolicyService();
      const downloads = new DownloadCoordinator();
      const registry = new BrowserSessionRegistry({
        permissions: (session, partition) => broker.registerSessionHandlers(session, partition),
        cookies: (session, partition) => cookiePolicy.attachToSession(session, partition),
        downloads: (session) => downloads.attachToSession(session),
        teardown: (session) => {
          broker.unregisterSessionHandlers(session);
          cookiePolicy.detachFromSession(session);
          downloads.detachSession(session);
        },
      });
      coordinator = new PrivateWindowCoordinator({
        permissionStore,
        resolveSession: (partition) => registry.get(partition),
        unregisterSession: (partition, session) => registry.unregister(partition, session),
      });

      const partition = coordinator.getOrCreatePrivatePartition();
      registry.register(partition, browserSession);
      const win = coordinator.createPrivateWindow() as any;

      expect(registry.get(partition)).toBe(browserSession);
      expect(browserSession.permissionCheckHandler).toEqual(expect.any(Function));
      expect(browserSession.permissionRequestHandler).toEqual(expect.any(Function));
      expect(browserSession.displayMediaRequestHandler).toEqual(expect.any(Function));
      expect(webRequest.onHeadersReceived).toHaveBeenCalledWith(expect.any(Function));
      expect(webRequest.onBeforeSendHeaders).toHaveBeenCalledWith(expect.any(Function));
      expect(browserSession.listenerCount('will-download')).toBe(1);

      win.emit('closed');
      expect(browserSession.clearStorageData).not.toHaveBeenCalled();
      (win as any).webContentsIsDestroyed = true;
      win.shellWebContents.emit('destroyed');
      await vi.waitFor(() => expect(coordinator.getCurrentPartition()).toBeNull());

      expect(browserSession.clearStorageData).toHaveBeenCalledOnce();
      expect(registry.get(partition)).toBeUndefined();
      expect(browserSession.permissionCheckHandler).toBeNull();
      expect(browserSession.permissionRequestHandler).toBeNull();
      expect(browserSession.displayMediaRequestHandler).toBeNull();
      expect(webRequest.onHeadersReceived).toHaveBeenLastCalledWith(null);
      expect(webRequest.onBeforeSendHeaders).toHaveBeenLastCalledWith(null);
      expect(browserSession.listenerCount('will-download')).toBe(0);
    });

    it('tears down directly when the last private window closes without active downloads', async () => {
      const prompt = vi.fn(async () => 'cancel' as const);
      coordinator.setDownloadClosureHandler(prompt);
      const browserSession = { clearStorageData: vi.fn(async () => undefined) } as any;
      const resolveSession = vi.fn(() => browserSession);
      const unregisterSession = vi.fn();
      coordinator.setSessionRegistry(resolveSession, unregisterSession);
      const partition = coordinator.getOrCreatePrivatePartition();
      const win = coordinator.createPrivateWindow() as any;

      win.emit('closed');
      expect(browserSession.clearStorageData).not.toHaveBeenCalled();
      (win as any).webContentsIsDestroyed = true;
      win.shellWebContents.emit('destroyed');
      await vi.waitFor(() => expect(coordinator.getCurrentPartition()).toBeNull());

      expect(prompt).not.toHaveBeenCalled();
      expect(resolveSession).toHaveBeenCalledWith(partition);
      expect(browserSession.clearStorageData).toHaveBeenCalledOnce();
      expect(unregisterSession).toHaveBeenCalledWith(partition, browserSession);
    });

    it('keeps the ephemeral session alive for an active private download when the user chooses continue', async () => {
      const browserSession = { clearStorageData: vi.fn(async () => undefined) } as any;
      const closeTabs = vi.fn(async () => true);
      const prompt = vi.fn(async () => 'continue' as const);
      let activeDownloads = 1;
      const partition = coordinator.getOrCreatePrivatePartition();
      coordinator.setSessionRegistry(() => browserSession);
      coordinator.setPrivateTabsCleanupHandler(closeTabs);
      coordinator.setActivePrivateDownloadsCountProvider(() => activeDownloads);
      coordinator.setDownloadClosureHandler(prompt);
      const win = coordinator.createPrivateWindow() as any;

      win.close();
      await vi.waitFor(() => expect(win.isDestroyed()).toBe(true));

      expect(closeTabs).toHaveBeenCalledWith('default', partition, `window-${win.id}`);
      expect(prompt).toHaveBeenCalledWith(1, 'default');
      expect(coordinator.isTransientHostActive()).toBe(true);
      expect(browserSession.clearStorageData).not.toHaveBeenCalled();
      expect(coordinator.getCurrentPartition()).toBe(partition);

      activeDownloads = 0;
      coordinator.finishTransientHost('default');
      await vi.waitFor(() => expect(coordinator.getCurrentPartition()).toBeNull());
      expect(browserSession.clearStorageData).toHaveBeenCalledOnce();
    });

    it('tears down when the final private download finishes during the close decision', async () => {
      const browserSession = { clearStorageData: vi.fn(async () => undefined) } as any;
      const closeTabs = vi.fn(async () => true);
      let activeDownloads = 1;
      const prompt = vi.fn(async () => {
        // Model a fast DownloadItem completion between the native choice and
        // the private window's `closed` event.
        activeDownloads = 0;
        return 'continue' as const;
      });
      const partition = coordinator.getOrCreatePrivatePartition();
      coordinator.setSessionRegistry(() => browserSession);
      coordinator.setPrivateTabsCleanupHandler(closeTabs);
      coordinator.setActivePrivateDownloadsCountProvider(() => activeDownloads);
      coordinator.setDownloadClosureHandler(prompt);
      const win = coordinator.createPrivateWindow() as any;

      win.close();
      await vi.waitFor(() => expect(coordinator.getCurrentPartition()).toBeNull());

      expect(win.isDestroyed()).toBe(true);
      expect(prompt).toHaveBeenCalledOnce();
      expect(closeTabs).toHaveBeenCalledOnce();
      expect(coordinator.isTransientHostActive()).toBe(false);
      expect(browserSession.clearStorageData).toHaveBeenCalledOnce();
      expect(coordinator.getCurrentPartition()).not.toBe(partition);
    });

    it('cancels active private downloads and clears the partition when the user chooses cancel', async () => {
      const browserSession = { clearStorageData: vi.fn(async () => undefined) } as any;
      const closeTabs = vi.fn(async () => true);
      const prompt = vi.fn(async () => 'cancel' as const);
      coordinator.setSessionRegistry(() => browserSession);
      coordinator.setPrivateTabsCleanupHandler(closeTabs);
      coordinator.setActivePrivateDownloadsCountProvider(() => 2);
      coordinator.setDownloadClosureHandler(prompt);
      const partition = coordinator.getOrCreatePrivatePartition();
      const win = coordinator.createPrivateWindow() as any;

      win.close();
      await vi.waitFor(() => expect(coordinator.getCurrentPartition()).toBeNull());

      expect(prompt).toHaveBeenCalledWith(2, 'default');
      expect(coordinator.isTransientHostActive()).toBe(false);
      expect(browserSession.clearStorageData).toHaveBeenCalledOnce();
      expect(closeTabs).toHaveBeenCalledWith('default', partition, `window-${win.id}`);
    });

    it('keeps a private window open when one of its tabs cancels beforeunload', async () => {
      const browserSession = { clearStorageData: vi.fn(async () => undefined) } as any;
      const closeTabs = vi.fn(async () => false);
      const prompt = vi.fn(async () => 'continue' as const);
      coordinator.setSessionRegistry(() => browserSession);
      coordinator.setPrivateTabsCleanupHandler(closeTabs);
      coordinator.setActivePrivateDownloadsCountProvider(() => 1);
      coordinator.setDownloadClosureHandler(prompt);
      coordinator.getOrCreatePrivatePartition();
      const win = coordinator.createPrivateWindow() as any;

      win.close();
      await vi.waitFor(() => expect(closeTabs).toHaveBeenCalledOnce());

      expect(win.isDestroyed()).toBe(false);
      expect(prompt).not.toHaveBeenCalled();
      expect(coordinator.getActiveWindowCount()).toBe(1);
    });

    it('revokes task closure during the download choice without trapping the live window in transient mode', async () => {
      const browserSession = { clearStorageData: vi.fn(async () => undefined) } as any;
      let valid = true, activeDownloads = 1;
      let choose!: (choice: 'continue') => void;
      const task = { closeTab: vi.fn(async () => true), canCommit: () => valid, finish: vi.fn() };
      const closeTabs = vi.fn(async () => true);
      const prompt = vi.fn(() => new Promise<'continue'>(resolve => { choose = resolve; }));
      coordinator.setSessionRegistry(() => browserSession);
      coordinator.setPrivateTabsCleanupHandler(closeTabs);
      coordinator.setTaskWindowCloseHandler(() => task);
      coordinator.setActivePrivateDownloadsCountProvider(() => activeDownloads);
      coordinator.setDownloadClosureHandler(prompt);
      const partition = coordinator.getOrCreatePrivatePartition();
      const win = coordinator.createPrivateWindow() as any;
      win.close();
      await vi.waitFor(() => expect(prompt).toHaveBeenCalledOnce());
      valid = false; choose('continue');
      await vi.waitFor(() => expect(task.finish).toHaveBeenCalledWith(false));
      expect(closeTabs).toHaveBeenCalledWith('default', partition, `window-${win.id}`, task);
      expect(win.isDestroyed()).toBe(false);
      expect(coordinator.isTransientHostActive()).toBe(false);
      expect(browserSession.clearStorageData).not.toHaveBeenCalled();
      coordinator.setTaskWindowCloseHandler(() => undefined);
      activeDownloads = 0;
      win.close();
      await vi.waitFor(() => expect(win.isDestroyed()).toBe(true));
      expect(browserSession.clearStorageData).toHaveBeenCalledOnce();
    });

    it('blocks partition reuse when Electron cannot confirm private storage cleanup', async () => {
      const partition = coordinator.getOrCreatePrivatePartition();
      const browserSession = { clearStorageData: vi.fn(async () => { throw new Error('clear failed'); }) } as any;
      const unregisterSession = vi.fn();
      coordinator.setSessionRegistry(() => browserSession, unregisterSession);

      await expect(coordinator.teardownPrivateSession()).rejects.toThrow('clear failed');

      expect(coordinator.getCurrentPartition()).toBe(partition);
      expect(unregisterSession).not.toHaveBeenCalled();
      expect(() => coordinator.getOrCreatePrivatePartition()).toThrow(/teardown is still in progress/);
    });

    it('tears down after closed without reading invalid BrowserWindow getters', async () => {
      const browserSession = { clearStorageData: vi.fn(async () => undefined) } as any;
      const unregisterSession = vi.fn();
      const partition = coordinator.getOrCreatePrivatePartition();
      coordinator.setSessionRegistry(() => browserSession, unregisterSession);
      const win = coordinator.createPrivateWindow() as any;
      win.rejectWebContentsAfterClosed = true;

      expect(() => win.emit('closed')).not.toThrow();
      expect(coordinator.getActiveWindowCount()).toBe(0);
      expect(browserSession.clearStorageData).not.toHaveBeenCalled();

      win.webContentsIsDestroyed = true;
      win.shellWebContents.emit('destroyed');
      await vi.waitFor(() => expect(coordinator.getCurrentPartition()).toBeNull());

      expect(browserSession.clearStorageData).toHaveBeenCalledOnce();
      expect(unregisterSession).toHaveBeenCalledWith(partition, browserSession);
    });

    it('isolates temporary in-memory permissions within the private lifecycle', async () => {
      const partition = coordinator.getOrCreatePrivatePartition();
      await permissionStore.setDecision(partition, 'https://secret.com', 'camera', 'allow-always');

      expect(await permissionStore.getDecision(partition, 'https://secret.com', 'camera')).toBe('allow-always');
      expect(await permissionStore.getDecision('default', 'https://secret.com', 'camera')).toBeNull();

      // Teardown
      await coordinator.teardownPrivateSession();
      expect(coordinator.getCurrentPartition()).toBeNull();

      // Next session receives a brand new partition
      const p2 = coordinator.getOrCreatePrivatePartition();
      expect(p2).not.toBe(partition);
      expect(await permissionStore.getDecision(p2, 'https://secret.com', 'camera')).toBeNull();
    });

    it('keeps private partitions isolated between profiles', () => {
      const alpha = coordinator.getOrCreatePrivatePartition('profile-alpha');
      const beta = coordinator.getOrCreatePrivatePartition('profile-beta');
      expect(alpha).not.toBe(beta);
      expect(coordinator.isPrivatePartition(alpha)).toBe(true);
      expect(coordinator.getCurrentPartition('profile-alpha')).toBe(alpha);
      expect(coordinator.getCurrentPartition('profile-beta')).toBe(beta);
    });

    it('rejects common windows from accessing or querying private partition', () => {
      const privPartition = coordinator.getOrCreatePrivatePartition();
      const commonSender = { id: 1 };
      
      expect(coordinator.isAuthorizedForPrivatePartition(commonSender, privPartition)).toBe(false);
      expect(coordinator.isAuthorizedForPrivatePartition(commonSender, 'default')).toBe(true);
    });
  });

  describe('Download Closure Flow: Cancel vs Continue', () => {
    it('cancels active private downloads and tears down session when chosen', async () => {
      coordinator.getOrCreatePrivatePartition();
      coordinator.registerPrivateDownload({
        id: 'dl-1',
        url: 'https://files.com/doc.pdf',
        filename: 'doc.pdf',
        savePath: '/tmp/doc.pdf',
        state: 'progressing',
      });

      expect(coordinator.getActiveDownloadsCount()).toBe(1);

      coordinator.cancelAllActiveDownloads();
      expect(coordinator.getActiveDownloadsCount()).toBe(0);

      await coordinator.teardownPrivateSession();
      expect(coordinator.getCurrentPartition()).toBeNull();
    });

    it('supports transient host mode until last download finishes then tears down', async () => {
      coordinator = new PrivateWindowCoordinator({
        permissionStore,
        onPromptDownloadClosure: async () => 'continue',
      });
      coordinator.getOrCreatePrivatePartition();
      coordinator.registerPrivateDownload({
        id: 'dl-2',
        url: 'https://files.com/video.mp4',
        filename: 'video.mp4',
        savePath: '/tmp/video.mp4',
        state: 'progressing',
      });

      // Closing the last private window asks whether active downloads should continue.
      await coordinator.handleWindowClosed();
      expect(coordinator.isTransientHostActive()).toBe(true);
      expect(() => coordinator.getOrCreatePrivatePartition()).toThrow(/still closing/);

      // Rejects new downloads in transient host
      expect(() => {
        coordinator.registerPrivateDownload({
          id: 'dl-3',
          url: 'https://files.com/other.zip',
          filename: 'other.zip',
          savePath: '/tmp/other.zip',
          state: 'progressing',
        });
      }).toThrow();

      // Download finishes
      coordinator.updateDownloadState('dl-2', 'completed');
      await Promise.resolve();
      expect(coordinator.getActiveDownloadsCount()).toBe(0);
      expect(coordinator.getCurrentPartition()).toBeNull();
      expect(coordinator.isTransientHostActive()).toBe(false);
    });
  });
});

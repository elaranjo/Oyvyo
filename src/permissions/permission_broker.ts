import type { DesktopCapturerSource, Session, WebContents } from 'electron';
import {
  type PermissionCapability,
  type PermissionDecision,
  SUPPORTED_CAPABILITY_MATRIX,
  mapElectronPermissionToCapability,
} from './types';
import {
  canonicalizeOrigin,
  isSecureContext,
} from './origin_resolver';
import { SitePermissionStore } from './permission_store';
import { permissionDiagnostics } from './permission_diagnostics';
import { windowContextRegistry } from '../profiles/window_context_registry';
// Import the leaf module directly so permission consumers do not pull the
// profiles barrel (which also registers settings IPC and the tab runtime).
// This keeps the broker side-effect free in isolated IPC tests and startup
// paths that intentionally mock only the Electron primitives they need.
import { assertSecurityPrerequisites } from '../profiles/security_prerequisites';

export interface PendingPermissionRequest {
  id: string;
  tabId?: string;
  webContentsId: number;
  origin: string;
  partition: string;
  capability: PermissionCapability;
  createdAt: number;
  resolve: (decision: PermissionDecision | 'deny') => void;
}

export interface PermissionPromptEvent {
  requestId: string;
  tabId?: string;
  origin: string;
  capability: PermissionCapability;
  description: string;
}

export type PromptRequestedListener = (event: PermissionPromptEvent) => void;
export type PromptDismissedListener = (event: { requestId: string; tabId?: string }) => void;

export interface SitePermissionBrokerOptions {
  permissionStore?: SitePermissionStore;
  onPromptRequested?: PromptRequestedListener;
  getTabIdForWebContents?: (webContents: WebContents) => string | undefined;
  getWebContentsForFrame?: (frame: Electron.WebFrameMain) => WebContents | undefined;
  selectDisplaySource?: (request: Electron.DisplayMediaRequestHandlerHandlerRequest) => Promise<DesktopCapturerSource | null>;
  useSystemPicker?: boolean;
}

export function isMacSystemPickerAvailable(platform = process.platform, systemVersion?: string): boolean {
  if (platform !== 'darwin') return false;
  let version = systemVersion;
  if (version === undefined) {
    if (typeof process.getSystemVersion !== 'function') return false;
    try {
      version = process.getSystemVersion();
    } catch {
      return false;
    }
  }
  const major = Number.parseInt(version.split('.')[0], 10);
  return Number.isFinite(major) && major >= 15;
}

export class SitePermissionBroker {
  private permissionStore: SitePermissionStore;
  private onPromptRequested?: PromptRequestedListener;
  private onPromptDismissed?: PromptDismissedListener;
  private getTabIdForWebContents?: (webContents: WebContents) => string | undefined;
  private getWebContentsForFrame?: (frame: Electron.WebFrameMain) => WebContents | undefined;
  private selectDisplaySource?: (request: Electron.DisplayMediaRequestHandlerHandlerRequest) => Promise<DesktopCapturerSource | null>;
  private useSystemPicker: boolean;
  private pendingRequests = new Map<string, PendingPermissionRequest>();
  private webContentsListeners = new Map<number, () => void>();

  constructor(options: SitePermissionBrokerOptions = {}) {
    this.permissionStore = options.permissionStore ?? new SitePermissionStore();
    this.onPromptRequested = options.onPromptRequested;
    this.getTabIdForWebContents = options.getTabIdForWebContents;
    this.getWebContentsForFrame = options.getWebContentsForFrame;
    this.selectDisplaySource = options.selectDisplaySource;
    this.useSystemPicker = options.useSystemPicker ?? isMacSystemPickerAvailable();
  }

  public getStore(): SitePermissionStore {
    return this.permissionStore;
  }

  public setPromptRequestedListener(listener: PromptRequestedListener): void {
    this.onPromptRequested = listener;
  }

  public setPromptDismissedListener(listener: PromptDismissedListener): void {
    this.onPromptDismissed = listener;
  }

  public setTabIdResolver(resolver: (webContents: WebContents) => string | undefined): void {
    this.getTabIdForWebContents = resolver;
  }

  /**
   * Registers permission check and request handlers on an Electron session.
   */
  public registerSessionHandlers(session: Session, partitionName = 'default'): void {
    assertSecurityPrerequisites();

    session.setPermissionCheckHandler(
      (webContents: WebContents | null, permission: string, requestingOrigin: string, details: any) => {
        return this.handlePermissionCheck(webContents, permission, requestingOrigin, details, partitionName);
      }
    );

    session.setPermissionRequestHandler(
      (
        webContents: WebContents,
        permission: string,
        callback: (permissionGranted: boolean) => void,
        details: any
      ) => {
        void this.handlePermissionRequest(webContents, permission, callback, details, partitionName);
      }
    );

    if (typeof session.setDisplayMediaRequestHandler === 'function') {
      session.setDisplayMediaRequestHandler((request, callback) => {
        void this.handleDisplayMediaRequest(request, callback, partitionName);
      }, { useSystemPicker: this.useSystemPicker });
    }

  }

  public unregisterSessionHandlers(session: Session): void {
    session.setPermissionCheckHandler(null);
    session.setPermissionRequestHandler(null);
    session.setDisplayMediaRequestHandler?.(null);
  }

  private async handleDisplayMediaRequest(
    request: Electron.DisplayMediaRequestHandlerHandlerRequest,
    callback: (streams: Electron.Streams | null) => void,
    partitionName: string,
  ): Promise<void> {
    const frame = request.frame;
    const webContents = frame ? this.getWebContentsForFrame?.(frame) : undefined;
    if (!frame || !webContents || frame !== frame.top || webContents.isDestroyed() || !request.videoRequested || !request.userGesture || !this.selectDisplaySource) {
      callback(null);
      return;
    }
    const context = windowContextRegistry.getContextForSender(webContents);
    const origin = canonicalizeOrigin(request.securityOrigin);
    if (!context || context.partition !== partitionName || !origin || !isSecureContext(origin)) {
      callback(null);
      return;
    }
    const tabId = this.getTabIdForWebContents?.(webContents);
    const decision = this.permissionStore.getDecisionSync(partitionName, origin, 'screen-share', tabId);
    if (decision !== 'allow-once' && decision !== 'allow-always') {
      callback(null);
      return;
    }
    try {
      const source = await this.selectDisplaySource(request);
      if (!source || frame.isDestroyed() || frame !== frame.top || webContents.isDestroyed() || canonicalizeOrigin(frame.url) !== origin) {
        callback(null);
        return;
      }
      callback({ video: source, ...(request.audioRequested && process.platform === 'win32' ? { audio: 'loopback' as const } : {}) });
    } catch {
      callback(null);
    }
  }

  /**
   * Synchronous check handler (e.g. navigator.permissions.query).
   * Does NOT show prompts; returns true/false based on existing decisions and preconditions.
   */
  public handlePermissionCheck(
    webContents: WebContents | null,
    permission: string,
    requestingOrigin: string,
    details: Record<string, unknown>,
    partitionName: string
  ): boolean {
    const capability = mapElectronPermissionToCapability(permission, details);
    if (!capability) {
      permissionDiagnostics.recordEvent({
        capability: 'unknown',
        rawUrlOrOrigin: requestingOrigin,
        partition: partitionName,
        decision: 'deny-unsupported',
        reason: `Unsupported capability '${permission}'`,
      });
      return false;
    }

    if (capability === 'screen-share' && !this.isTrustedDisplayCaller(webContents, partitionName, details)) {
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: requestingOrigin,
        partition: partitionName,
        decision: 'deny-invalid-context',
        reason: 'Display capture requires a registered top-level browser tab in its owning partition',
      });
      return false;
    }

    const effectiveOrigin = this.resolveTrustedOrigin(webContents, requestingOrigin, details);
    if (!effectiveOrigin) {
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: requestingOrigin,
        partition: partitionName,
        decision: 'deny-invalid-context',
        reason: 'Opaque or invalid origin',
      });
      return false;
    }

    const requirement = SUPPORTED_CAPABILITY_MATRIX[capability];
    if (requirement.requiresSecureContext && !isSecureContext(effectiveOrigin)) {
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: effectiveOrigin,
        partition: partitionName,
        decision: 'deny-invalid-context',
        reason: 'Insecure context for capability requiring HTTPS/secure context',
      });
      return false;
    }

    const tabId = webContents ? this.getTabIdForWebContents?.(webContents) : undefined;
    const decision = this.permissionStore.getDecisionSync(partitionName, effectiveOrigin, capability, tabId);
    return decision === 'allow-always' || decision === 'allow-once';
  }

  /**
   * Asynchronous permission request handler.
   */
  public async handlePermissionRequest(
    webContents: WebContents,
    permission: string,
    callback: (permissionGranted: boolean) => void,
    details: Record<string, unknown>,
    partitionName: string
  ): Promise<void> {
    if (!webContents || webContents.isDestroyed()) {
      callback(false);
      return;
    }

    const capability = mapElectronPermissionToCapability(permission, details);
    const rawOrigin = (details?.requestingUrl as string) || webContents.getURL();

    if (!capability) {
      permissionDiagnostics.recordEvent({
        capability: 'unknown',
        rawUrlOrOrigin: rawOrigin,
        partition: partitionName,
        decision: 'deny-unsupported',
        reason: `Unsupported permission capability '${permission}'`,
      });
      callback(false);
      return;
    }

    if (capability === 'screen-share' && !this.isTrustedDisplayCaller(webContents, partitionName, details)) {
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: (details?.requestingUrl as string) || webContents.getURL(),
        partition: partitionName,
        decision: 'deny-invalid-context',
        reason: 'Display capture requires a registered top-level browser tab in its owning partition',
      });
      callback(false);
      return;
    }

    const effectiveOrigin = this.resolveTrustedOrigin(webContents, rawOrigin, details);
    if (!effectiveOrigin) {
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: rawOrigin,
        partition: partitionName,
        decision: 'deny-invalid-context',
        reason: 'Origin is opaque, malformed, or mismatching trusted webContents origin',
      });
      callback(false);
      return;
    }

    const requirement = SUPPORTED_CAPABILITY_MATRIX[capability];

    // 1. Secure context precondition
    if (requirement.requiresSecureContext && !isSecureContext(effectiveOrigin)) {
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: effectiveOrigin,
        partition: partitionName,
        decision: 'deny-invalid-context',
        reason: 'Origin is not in a secure context',
      });
      callback(false);
      return;
    }

    // 2. Gesture precondition
    if (requirement.requiresUserGesture && details && details.userGesture === false) {
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: effectiveOrigin,
        partition: partitionName,
        decision: 'deny-missing-gesture',
        reason: 'Capability requires active user gesture',
      });
      callback(false);
      return;
    }

    const tabId = this.getTabIdForWebContents?.(webContents);
    const webContentsId = webContents.id;

    // 3. Consult existing decision in store
    const existingDecision = await this.permissionStore.getDecision(
      partitionName,
      effectiveOrigin,
      capability,
      tabId
    );

    if (capability === 'screen-share' && (
      webContents.isDestroyed() ||
      webContents.id !== webContentsId ||
      !this.isTrustedDisplayCaller(webContents, partitionName, details) ||
      this.getTabIdForWebContents?.(webContents) !== tabId ||
      canonicalizeOrigin(webContents.getURL()) !== effectiveOrigin
    )) {
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: effectiveOrigin,
        partition: partitionName,
        decision: 'deny-invalid-context',
        reason: 'Display capture caller changed while the permission decision was loading',
      });
      callback(false);
      return;
    }

    if (existingDecision === 'allow-always' || existingDecision === 'allow-once') {
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: effectiveOrigin,
        partition: partitionName,
        decision: existingDecision,
        reason: 'Granted from stored/transient decision',
      });
      callback(true);
      return;
    }

    if (existingDecision === 'deny') {
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: effectiveOrigin,
        partition: partitionName,
        decision: 'deny',
        reason: 'Denied from stored rule',
      });
      callback(false);
      return;
    }

    // 4. No existing decision -> Create pending prompt request
    const requestId = `site-perm-req-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    let hasResolved = false;

    const singleCallback = (decision: PermissionDecision | 'deny') => {
      if (hasResolved) return;
      hasResolved = true;
      this.pendingRequests.delete(requestId);

      const isGranted = decision === 'allow-once' || decision === 'allow-always';
      permissionDiagnostics.recordEvent({
        capability,
        rawUrlOrOrigin: effectiveOrigin,
        partition: partitionName,
        decision,
        reason: 'Resolved from user prompt',
      });

      callback(isGranted);
    };

    const pending: PendingPermissionRequest = {
      id: requestId,
      tabId,
      webContentsId: webContents.id,
      origin: effectiveOrigin,
      partition: partitionName,
      capability,
      createdAt: Date.now(),
      resolve: singleCallback,
    };

    this.pendingRequests.set(requestId, pending);
    this.bindWebContentsLifecycle(webContents);

    // Dispatch prompt event to UI
    if (this.onPromptRequested) {
      this.onPromptRequested({
        requestId,
        tabId,
        origin: effectiveOrigin,
        capability,
        description: requirement.description,
      });
    } else {
      // If no prompt UI attached (e.g. headless/unattended), fail closed
      singleCallback('deny');
    }
  }

  /**
   * Resolves a pending permission request prompt.
   * Can be 'allow-once', 'allow-always', or 'deny'.
   */
  public async resolvePrompt(
    requestId: string,
    decision: PermissionDecision,
    expectedPartition?: string,
  ): Promise<boolean> {
    const pending = this.pendingRequests.get(requestId);
    if (!pending || (expectedPartition !== undefined && pending.partition !== expectedPartition)) {
      return false;
    }

    // Persist or store transient decision
    await this.permissionStore.setDecision(
      pending.partition,
      pending.origin,
      pending.capability,
      decision,
      pending.tabId
    );

    // Resolve the single callback
    pending.resolve(decision);
    return true;
  }

  /**
   * Cancels/invalidates any pending requests for a specific tab or webContents.
   */
  public invalidateRequestsForWebContents(webContentsId: number): void {
    for (const [id, req] of Array.from(this.pendingRequests.entries())) {
      if (req.webContentsId === webContentsId) {
        this.onPromptDismissed?.({ requestId: id, tabId: req.tabId });
        req.resolve('deny');
        this.pendingRequests.delete(id);
      }
    }
  }

  public invalidateRequestsForTab(tabId: string): void {
    for (const [id, req] of Array.from(this.pendingRequests.entries())) {
      if (req.tabId === tabId) {
        this.onPromptDismissed?.({ requestId: id, tabId: req.tabId });
        req.resolve('deny');
        this.pendingRequests.delete(id);
      }
    }
    this.permissionStore.clearTransientGrantsForTab(tabId);
  }

  /**
   * Derives trusted origin from webContents and requestingUrl, rejecting spoofing.
   */
  private resolveTrustedOrigin(
    webContents: WebContents | null,
    rawRequestingUrl: string,
    details: Record<string, unknown>
  ): string | null {
    const declaredOrigin = canonicalizeOrigin(rawRequestingUrl);
    if (!declaredOrigin) return null;

    if (!webContents || webContents.isDestroyed()) {
      return declaredOrigin;
    }

    const currentUrl = webContents.getURL();
    const currentOrigin = canonicalizeOrigin(currentUrl);

    // If webContents has navigated to a page, verify that requestingUrl matches the origin
    if (currentOrigin && currentOrigin !== 'oyvyo://app') {
      if (declaredOrigin !== currentOrigin) {
        // Cross-origin iframe or spoofed origin: check if security details specify frame
        if (details?.isMainFrame === false) {
          // Subframe request: must still be a valid canonical origin
          return declaredOrigin;
        }
        // Spoofed main frame origin
        return null;
      }
    }

    return declaredOrigin;
  }

  private isTrustedDisplayCaller(
    webContents: WebContents | null,
    partitionName: string,
    details: Record<string, unknown>,
  ): boolean {
    if (!webContents || webContents.isDestroyed() || details?.isMainFrame !== true) return false;
    const context = windowContextRegistry.getContextForSender(webContents);
    const tabId = this.getTabIdForWebContents?.(webContents);
    return context?.partition === partitionName && Boolean(tabId);
  }

  private bindWebContentsLifecycle(webContents: WebContents): void {
    const id = webContents.id;
    if (this.webContentsListeners.has(id)) return;

    const onNavigation = () => {
      this.invalidateRequestsForWebContents(id);
      const tabId = this.getTabIdForWebContents?.(webContents);
      if (tabId) {
        this.permissionStore.clearTransientGrantsForTab(tabId);
      }
    };

    const onDestroyed = () => {
      this.invalidateRequestsForWebContents(id);
      const tabId = this.getTabIdForWebContents?.(webContents);
      if (tabId) {
        this.permissionStore.clearTransientGrantsForTab(tabId);
      }
      this.webContentsListeners.delete(id);
    };

    webContents.on('did-start-navigation', onNavigation);
    webContents.on('destroyed', onDestroyed);

    this.webContentsListeners.set(id, () => {
      try {
        webContents.removeListener('did-start-navigation', onNavigation);
        webContents.removeListener('destroyed', onDestroyed);
      } catch {
        // Permission cleanup must not fail the browser event handler.
      }
    });
  }
}

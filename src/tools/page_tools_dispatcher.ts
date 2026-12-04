import {openNativePageShare,nativePageShareAvailable} from './native_page_share';
import {copyVerifiedNativeUrl,readVerifiedNativeClipboard,type ClipboardDelivery} from './native_clipboard_delivery';
import {NativeExportCapture,type NativeExportLease} from './native_export_capture';
import { saveVerifiedNativePage, readVerifiedNativePage, NativePageDeliveryError, type NativePageFormat } from './native_page_delivery';
import { writeVerifiedNativeFile, readVerifiedNativeFile, NativeFileDeliveryError } from './native_file_delivery';
import { isAgentPdfExportArtifactSafe } from '../core/agent_pdf';
import { isAgentNativePageArtifactSafe } from './native_page_privacy';
import { isNativeToolObservation, type NativeToolObservation } from './native_tool_observation';
import { isProtectedAuthUrl } from '../security/protected_auth';
import { safeAgentFailure } from '../security/agent_failure';
import { NativeToolReadbackStore, isNativeDocumentWitness, type NativeReadbackRequest } from './native_tool_readback';
import { createHash } from 'crypto';
import type { BrowserTaskToolExecutionRequest, BrowserTaskToolExecutionResult, TerminalWindowTaskExecutionRequest, TerminalWindowTaskExecutionResult } from './browser_task_execution';
import fs from 'fs';
import path from 'path';
import { dialog, clipboard } from 'electron';
import * as nativeElectron from 'electron';
import type { WebContents, Input } from 'electron';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { getActiveTabIdForWindow, getBrowserTabs, getTabWindowIdForWebContents, getWindowRefForTab, createTab, createTabForTask, getTaskSelfCloseSurvivor, getTaskLastTabClosePolicy, closeLastTabWithReplacementForTask, closeLastWindowForTask, selfCloseTabForTask, closeTabForTask, activateTabForTask, switchToTab, closeTab } from '../main/tabs';
import { browserToolCapabilities, isBrowserToolScope, browserToolActionCommand, browserToolCommandDigest, browserPageToolInvocation, admitBrowserToolProposal, isBrowserTabTransitionReceipt, type BrowserTabTransitionReceipt, isBrowserToolDispatchReceipt, isBrowserToolPlanningContext, type BrowserToolScope, type BrowserToolCapability } from './browser_task_contracts';
import type { BrowserTab } from '../main/tabs';
import { zoomStore } from './zoom_store';
import { findSessionManager } from './find_session';
import {
  clampZoomLevel,
  getNextZoomLevel,
  extractCanonicalOrigin,
} from './types';
import type {
  PageToolCommandId,
  CommandResult,
  FindInPageOptions,
  ZoomState,
  PrintOptions,
  PrintToPdfOptions,
  SavePageOptions,
} from './types';
import { buildNativeContextMenu } from './context_menu';
import { ProfileStorageFactory } from '../profiles/storage_factory';

export function getProfileDefaultZoom(profileId: string): number {
  try {
    const factory = new ProfileStorageFactory();
    let settingsFile: string;
    try {
      settingsFile = factory.getStoreFilePath(profileId, 'browser-settings');
    } catch {
      settingsFile = path.join(process.cwd(), 'user_data', 'profiles', profileId, 'browser-settings.json');
    }
    if (fs.existsSync(settingsFile)) {
      const raw = fs.readFileSync(settingsFile, 'utf-8');
      const parsed = JSON.parse(raw);
      const zoom = parsed?.data?.appearance?.defaultZoomLevel ?? parsed?.appearance?.defaultZoomLevel;
      if (typeof zoom === 'number' && !Number.isNaN(zoom)) {
        return clampZoomLevel(zoom);
      }
    }
  } catch {
    // Ignore fallback to 1.0
  }
  return 1.0;
}

export class PageToolsDispatcher {
  private readonly nativeExports=new NativeExportCapture();
  private readonly nativeShareTarget={};
  public waitForNativeShareIdle():Promise<void>{return this.nativeExports.whenIdle(this.nativeShareTarget);}
  public waitForNativeClipboardIdle():Promise<void>{return this.nativeExports.whenIdle(clipboard);}
  public waitForNativeExportIdle(contents:WebContents):Promise<void>{return this.nativeExports.whenIdle(contents);}
  private agentBusy = false;
  private agentControlRevision = 0;
  private agentMode: 'USER' | 'AI' = 'USER';
  private tabCloseSnapshots = new WeakMap<WebContents, { key: string; targets: Map<string, { contents: WebContents; navigation: number; urlDigest: string }> }>();
  private selfClosePlans = new WeakMap<WebContents, { key: string; survivorId: string; tabIds: string[] }>();
  private terminalWindowPlans = new WeakMap<WebContents, { key: string; revision: number }>();
  private lastTabPlans = new WeakMap<WebContents, { key: string; revision: number }>();
  private tabNavigation = new WeakMap<WebContents, { revision: number }>();
  private taskTabScopeKey(scope: BrowserToolScope) { return JSON.stringify([scope.task_id, scope.profile_id, scope.window_id, scope.tab_id, scope.objective_revision, scope.generation, scope.observation_fingerprint]); }
  private tabTargetIsCurrent(scope: BrowserToolScope, targetId: string): boolean {
    const source = getBrowserTabs().get(scope.tab_id)?.view?.webContents, target = getBrowserTabs().get(targetId)?.view?.webContents;
    const snapshot = source && this.tabCloseSnapshots.get(source), witness = snapshot?.targets.get(targetId);
    return Boolean(snapshot?.key === this.taskTabScopeKey(scope) && witness && target && !target.isDestroyed() && witness.contents === target &&
      this.tabNavigation.get(target)?.revision === witness.navigation && createHash('sha256').update(target.getURL()).digest('hex') === witness.urlDigest);
  }
  /** Capture target identity before planning; never grants mutation or refreshes an old approval. */
  public prepareTaskToolContext(scope: BrowserToolScope, tabActivation = false, tabCreation = false, tabSelfClose = false, tabLastReplacement = false, tabTerminalClose = false, pdfExport = false, pageExport = false, clipboardCopy = false, pageShare = false) {
    const source = getBrowserTabs().get(scope.tab_id)?.view?.webContents, inventory = this.scopedTaskTabs(scope);
    const survivorId = tabSelfClose ? getTaskSelfCloseSurvivor(scope) : undefined;
    const lastPolicy = (tabSelfClose && tabLastReplacement || tabTerminalClose) ? getTaskLastTabClosePolicy(scope) : undefined;
    if (source && inventory) {
      if (lastPolicy?.policy === 'close-window' && tabTerminalClose) this.terminalWindowPlans.set(source, { key: this.taskTabScopeKey(scope), revision: lastPolicy.revision });
      else this.terminalWindowPlans.delete(source);
      if (lastPolicy?.policy === 'new-tab' && tabSelfClose && tabLastReplacement) this.lastTabPlans.set(source, { key: this.taskTabScopeKey(scope), revision: lastPolicy.revision });
      else this.lastTabPlans.delete(source);
      if (survivorId) this.selfClosePlans.set(source, { key: this.taskTabScopeKey(scope), survivorId, tabIds: [...inventory.state.tab_ids] });
      else this.selfClosePlans.delete(source);
      const targets = new Map<string, { contents: WebContents; navigation: number; urlDigest: string }>();
      for (const id of new Set([...(tabActivation ? inventory.activatable : inventory.closable), ...(survivorId ? [scope.tab_id, survivorId] : lastPolicy && (lastPolicy.policy === 'new-tab' || tabTerminalClose && lastPolicy.policy === 'close-window') ? [scope.tab_id] : [])])) {
        const contents = getBrowserTabs().get(id)!.view.webContents;
        let state = this.tabNavigation.get(contents);
        if (!state) {
          state = { revision: 0 }; this.tabNavigation.set(contents, state);
          const tracked = state;
          contents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => { if (isMainFrame !== false) tracked.revision++; });
        }
        targets.set(id, { contents, navigation: state.revision, urlDigest: createHash('sha256').update(contents.getURL()).digest('hex') });
      }
      this.tabCloseSnapshots.set(source, { key: this.taskTabScopeKey(scope), targets });
    }
    return this.getTaskToolExecutionCapabilities(scope, tabActivation, tabCreation, tabSelfClose, tabLastReplacement, tabTerminalClose, pdfExport, pageExport,clipboardCopy,pageShare);
  }
  private plannedLastTabReplacement(scope: BrowserToolScope): boolean {
    const contents = getBrowserTabs().get(scope.tab_id)?.view?.webContents, plan = contents && this.lastTabPlans.get(contents), current = getTaskLastTabClosePolicy(scope);
    return Boolean(plan && current?.policy === 'new-tab' && current.revision === plan.revision && plan.key === this.taskTabScopeKey(scope) && this.tabTargetIsCurrent(scope, scope.tab_id));
  }

  private plannedTerminalWindowClose(scope: BrowserToolScope): boolean {
    const contents = getBrowserTabs().get(scope.tab_id)?.view?.webContents, plan = contents && this.terminalWindowPlans.get(contents), current = getTaskLastTabClosePolicy(scope);
    return Boolean(plan && current?.policy === 'close-window' && current.revision === plan.revision && plan.key === this.taskTabScopeKey(scope) && this.tabTargetIsCurrent(scope, scope.tab_id));
  }

  private plannedSelfCloseSurvivor(scope: BrowserToolScope): string | undefined {
    const source = getBrowserTabs().get(scope.tab_id)?.view?.webContents, plan = source && this.selfClosePlans.get(source), inventory = this.scopedTaskTabs(scope);
    return plan && inventory && plan.key === this.taskTabScopeKey(scope) && getTaskSelfCloseSurvivor(scope) === plan.survivorId &&
      this.tabTargetIsCurrent(scope, scope.tab_id) && this.tabTargetIsCurrent(scope, plan.survivorId) &&
      JSON.stringify(plan.tabIds) === JSON.stringify(inventory.state.tab_ids) ? plan.survivorId : undefined;
  }

  private activationReadbacks = new WeakMap<WebContents, { before: BrowserToolScope; actionId: string; digest: string; targetId: string; target: WebContents; tool: 'tab_activate' | 'tab_create'; previousTabs?: Map<string, WebContents> }>();
  /** Inventory after physical activation, before Rust's separate scope commit. */
  public observeTaskTabTransition(input: Pick<NativeReadbackRequest, 'before' | 'actionId' | 'commandSha256'>): NativeToolObservation {
    const before = { ...input.before };
    const packet = (state: NativeToolObservation['state']): NativeToolObservation => ({ schema_version: 1, before, action_id: input.actionId, command_sha256: input.commandSha256, state });
    if (!isNativeToolObservation(packet({ kind: 'unavailable', reason: 'not_observable' }))) throw new Error('Invalid native tab transition identity');
    const source = getBrowserTabs().get(before.tab_id)?.view?.webContents;
    const record = source && this.activationReadbacks.get(source);
    if (!record || record.actionId !== input.actionId || record.digest !== input.commandSha256 ||
        this.taskTabScopeKey(record.before) !== this.taskTabScopeKey(before)) return packet({ kind: 'unavailable', reason: 'request_replaced' });
    const inventory = this.scopedTaskTabs(before);
    if (!inventory || !inventory.activatable.includes(record.targetId) || getBrowserTabs().get(record.targetId)?.view?.webContents !== record.target ||
        inventory.state.active_tab_id !== record.targetId) return packet({ kind: 'unavailable', reason: 'context_changed' });
    if (record.tool === 'tab_create') {
      if (!record.previousTabs || inventory.state.tab_ids.length !== record.previousTabs.size + 1 || record.previousTabs.has(record.targetId) ||
          [...record.previousTabs].some(([id, wc]) => !inventory.state.tab_ids.includes(id) || getBrowserTabs().get(id)?.view?.webContents !== wc)) return packet({ kind: 'unavailable', reason: 'context_changed' });
      return packet({ kind: 'tab_creation', previous_tab_ids: [...record.previousTabs.keys()], tab_ids: inventory.state.tab_ids, active_tab_id: record.targetId, created_tab_id: record.targetId });
    }
    const result = packet(inventory.state);
    return isNativeToolObservation(result) ? result : packet({ kind: 'unavailable', reason: 'not_observable' });
  }
  /** Bind independent readback to the destination only after the SDK accepts Rust's ACK. */
  public bindTaskTabTransition(receipt: BrowserTabTransitionReceipt, document: import('./native_tool_readback').NativeDocumentWitness): void {
    if (!receipt || !isBrowserTabTransitionReceipt(receipt, { before: receipt.before, actionId: receipt.action_id, digest: receipt.command_sha256, targetTabId: receipt.tab_id }) || !isNativeDocumentWitness(document)) throw new Error('Invalid native tab transition binding');
    const observed = this.observeTaskTabTransition({ before: receipt.before, actionId: receipt.action_id, commandSha256: receipt.command_sha256 });
    const contents = getBrowserTabs().get(receipt.tab_id)?.view?.webContents;
    if (!contents || (observed.state.kind !== 'tabs' && observed.state.kind !== 'tab_creation') || observed.state.active_tab_id !== receipt.tab_id) throw new Error('Native tab transition context changed');
    this.nativeReadbacks.record(contents, receipt.before, receipt.action_id, receipt.command_sha256, observed.state.kind === 'tab_creation' ? 'tab_create' : 'tab_activate', document, undefined, observed.state.kind === 'tab_creation' ? observed.state : undefined);
  }
  private taskFindOwners = new WeakMap<WebContents, { taskId: string; queryDigest: string }>();
  private nativeReadbacks = new NativeToolReadbackStore({ contents: scope => getBrowserTabs().get(scope.tab_id)?.view?.webContents,
    isLive: (scope, contents, tool, requestId) => {
      if (getBrowserTabs().get(scope.tab_id)?.view?.webContents !== contents || !this.getTaskToolContractCapabilities(scope).capabilities.some(item => item.available)) return false;
      if (!['find', 'find_next'].includes(tool)) return true;
      const session = findSessionManager.getSession(scope.tab_id), owner = this.taskFindOwners.get(contents);
      return Boolean(session && owner && owner.taskId === scope.task_id && session.activeRequestId === requestId &&
        owner.queryDigest === createHash('sha256').update(JSON.stringify([session.query, session.matchCase])).digest('hex'));
    },
    defaultZoom: getProfileDefaultZoom, tabs: scope => this.scopedTaskTabs(scope)?.state,
    tabTargetState: (scope, id, expected) => {
      const current = getBrowserTabs().get(id);
      if (!current) return expected.isDestroyed() ? 'closed' : 'context_changed';
      const source = getBrowserTabs().get(scope.tab_id);
      return current.view?.webContents === expected && !expected.isDestroyed() && current.profileId === scope.profile_id &&
        current.windowId === scope.window_id && current.partition === source?.partition ? 'present' : 'context_changed';
    } });

  /** Same-profile local consent label; it never enters planner/readback payloads. */
  public describeTaskTabTarget(scope: BrowserToolScope, targetId: string, tool: 'tab_close' | 'tab_activate' = 'tab_close'): string | undefined {
    if (tool === 'tab_close' && targetId === scope.tab_id) {
      const survivor = this.plannedSelfCloseSurvivor(scope);
      if (!survivor && this.plannedTerminalWindowClose(scope)) return `${Array.from((getBrowserTabs().get(scope.tab_id)?.title || scope.tab_id).trim()).slice(0,100).join('')} → fechar janela`;
      if (!survivor) return this.plannedLastTabReplacement(scope) ? `${getBrowserTabs().get(scope.tab_id)?.title || scope.tab_id} → oyvyo://newtab` : undefined;
      return [getBrowserTabs().get(scope.tab_id)?.title || scope.tab_id, getBrowserTabs().get(survivor)?.title || survivor].map(title => Array.from(title.trim()).slice(0, 100).join('')).join(' → ');
    }
    if (!this.tabTargetIsCurrent(scope, targetId) || !(tool === 'tab_activate' ? this.scopedTaskTabs(scope)?.activatable : this.scopedTaskTabs(scope)?.closable)?.includes(targetId)) return undefined;
    const title = getBrowserTabs().get(targetId)?.title;
    return title?.trim() ? Array.from(title.trim()).slice(0, 240).join('') : undefined;
  }

  private scopedTaskTabs(scope: BrowserToolScope) {
    if (!this.getTaskToolContractCapabilities(scope).capabilities.some(item => item.available)) return undefined;
    const source = getBrowserTabs().get(scope.tab_id);
    if (!source) return undefined;
    const owner = getWindowRefForTab(source.id);
    if (!owner || owner.isDestroyed()) return undefined;
    const tabs = [...getBrowserTabs().values()].filter(tab => tab.windowId === scope.window_id);
    if (tabs.some(tab => tab.profileId !== scope.profile_id || tab.partition !== source.partition || getWindowRefForTab(tab.id) !== owner || !tab.view?.webContents || tab.view.webContents.isDestroyed() ||
      windowContextRegistry.getContextForSender(tab.view.webContents)?.id !== scope.profile_id ||
      windowContextRegistry.getContextForSender(tab.view.webContents)?.partition !== source.partition ||
      windowContextRegistry.getContextForSender(tab.view.webContents)?.status !== 'active')) return undefined;
    if (tabs.length > 128) return undefined;
    return { state: { kind: 'tabs' as const, tab_ids: tabs.map(tab => tab.id), active_tab_id: getActiveTabIdForWindow(scope.window_id) },
      activatable: tabs.filter(tab => tab.id !== scope.tab_id && !tab.closing && !tab.pendingSensitiveAction && !tab.beforeUnloadPending && !isProtectedAuthUrl(tab.view.webContents.getURL())).map(tab => tab.id),
      closable: tabs.filter(tab => tab.id !== scope.tab_id && !tab.closing && !tab.isPinned && !tab.pendingSensitiveAction && !tab.beforeUnloadPending && !isProtectedAuthUrl(tab.view.webContents.getURL())).map(tab => tab.id) };
  }

  public observeTaskTool(request: NativeReadbackRequest) { return this.nativeReadbacks.observe(request); }


  public setAgentStatus(busy: boolean, mode: 'USER' | 'AI'): void {
    if(this.agentBusy!==busy||this.agentMode!==mode)this.agentControlRevision++;
    this.agentBusy = busy;
    this.agentMode = mode;
  }

  public isAgentControlActive(): boolean {
    return this.agentBusy || this.agentMode === 'AI';
  }

  /** Read-only service discovery. It neither impersonates an IPC sender nor
   * bypasses manual control guards. Executable task services are exposed separately. */
  public getTaskToolContractCapabilities(scope: BrowserToolScope): { schemaVersion: 1; executionReady: false; capabilities: BrowserToolCapability[] } {
    const unavailable = () => ({ schemaVersion: 1 as const, executionReady: false as const,
      capabilities: browserToolCapabilities(process.platform, process.arch, {}, false) });
    if (!isBrowserToolScope(scope)) return unavailable();
    const tab = getBrowserTabs().get(scope.tab_id);
    const contents = tab?.view?.webContents;
    const owner = tab ? getWindowRefForTab(tab.id) : null;
    if (!tab || !contents || contents.isDestroyed() || !owner || owner.isDestroyed() ||
        tab.profileId !== scope.profile_id || tab.windowId !== scope.window_id) return unavailable();
    const profile = windowContextRegistry.getContextForSender(contents);
    const ownerProfile = windowContextRegistry.getContextForSender(owner.webContents);
    const lifecycle = windowContextRegistry.getWindowLifecycle(owner);
    if (profile?.id !== scope.profile_id || ownerProfile?.id !== scope.profile_id ||
        profile.partition !== tab.partition || ownerProfile.partition !== tab.partition ||
        profile.status !== 'active' || ownerProfile.status !== 'active' || lifecycle?.state !== 'active' ||
        lifecycle.ownerProfileId !== scope.profile_id || lifecycle.partition !== tab.partition) return unavailable();
    return { schemaVersion: 1, executionReady: false,
      capabilities: browserToolCapabilities(process.platform, process.arch, {
        createTab, activateTab: switchToTab, closeTab, webContents: contents,
        saveDialog: dialog?.showSaveDialog, clipboardWrite: clipboard?.writeText,
        // Opening an OS menu is a service capability, not proof of delivery.
        share:{available:nativePageShareAvailable(process.platform,'ShareMenu' in nativeElectron?nativeElectron.ShareMenu:undefined),execute:openNativePageShare},
      }) };
  }

  /** Read-only host observation. It grants no tool permission or dispatch. */
  public readTaskZoomBaseline(scope: { profileId: string; tabId: string; windowId: string }): { factor: number; default_factor: number } | undefined {
    const current = () => {
      const tab = getBrowserTabs().get(scope.tabId), contents = tab?.view?.webContents;
      const owner = tab && getWindowRefForTab(tab.id);
      if (!tab || !contents || contents.isDestroyed() || !owner || owner.isDestroyed() ||
          tab.profileId !== scope.profileId || tab.windowId !== scope.windowId || getActiveTabIdForWindow(scope.windowId) !== scope.tabId) return undefined;
      const profile = windowContextRegistry.getContextForSender(contents), ownerProfile = windowContextRegistry.getContextForSender(owner.webContents);
      const lifecycle = windowContextRegistry.getWindowLifecycle(owner);
      if (profile?.id !== scope.profileId || ownerProfile?.id !== scope.profileId || profile.partition !== tab.partition ||
          ownerProfile.partition !== tab.partition || profile.status !== 'active' || ownerProfile.status !== 'active' ||
          lifecycle?.state !== 'active' || lifecycle.ownerProfileId !== scope.profileId || lifecycle.partition !== tab.partition) return undefined;
      return contents;
    };
    try {
      const contents = current();
      if (!contents || typeof contents.getZoomFactor !== 'function') return undefined;
      const url = contents.getURL(), factor = contents.getZoomFactor(), default_factor = getProfileDefaultZoom(scope.profileId);
      if (![factor, default_factor].every(n => Number.isFinite(n) && n >= 0.25 && n <= 5) || current() !== contents ||
          contents.getURL() !== url || contents.getZoomFactor() !== factor || getProfileDefaultZoom(scope.profileId) !== default_factor) return undefined;
      return { factor, default_factor };
    } catch { return undefined; }
  }

  /** A complete inventory of the current window, not the bounded planning allowlist. */
  public readTaskTabsBaseline(scope: { profileId: string; tabId: string; windowId: string }): { tab_ids: string[]; active_tab_id: string } | undefined {
    const capture = () => {
      const source = getBrowserTabs().get(scope.tabId), contents = source?.view?.webContents;
      const owner = source && getWindowRefForTab(source.id);
      if (!source || !contents || contents.isDestroyed() || !owner || owner.isDestroyed() || source.profileId !== scope.profileId ||
          source.windowId !== scope.windowId || getActiveTabIdForWindow(scope.windowId) !== scope.tabId) return undefined;
      const profile = windowContextRegistry.getContextForSender(contents), ownerProfile = windowContextRegistry.getContextForSender(owner.webContents);
      const lifecycle = windowContextRegistry.getWindowLifecycle(owner);
      if (profile?.id !== scope.profileId || ownerProfile?.id !== scope.profileId || profile.partition !== source.partition ||
          ownerProfile.partition !== source.partition || profile.status !== 'active' || ownerProfile.status !== 'active' ||
          lifecycle?.state !== 'active' || lifecycle.ownerProfileId !== scope.profileId || lifecycle.partition !== source.partition) return undefined;
      const tabs = [...getBrowserTabs().values()].filter(tab => tab.windowId === scope.windowId);
      if (tabs.length > 128 || tabs.some(tab => {
        const wc = tab.view?.webContents, context = wc && windowContextRegistry.getContextForSender(wc);
        // Control characters are deliberately rejected in tab identities.
        // eslint-disable-next-line no-control-regex
        return !tab.id || !tab.id.trim() || Buffer.byteLength(tab.id, 'utf8') > 128 || /[\u0000-\u001f\u007f-\u009f]/u.test(tab.id) ||
          tab.profileId !== scope.profileId || tab.partition !== source.partition || tab.closing || getWindowRefForTab(tab.id) !== owner || !wc || wc.isDestroyed() ||
          context?.id !== scope.profileId || context.partition !== source.partition || context.status !== 'active';
      }) || new Set(tabs.map(tab => tab.id)).size !== tabs.length || !tabs.includes(source)) return undefined;
      return { tabs: tabs.map(tab => ({ tab, id: tab.id, contents: tab.view.webContents })), contents, owner, url: contents.getURL() };
    };
    try {
      const first = capture(), second = capture();
      if (!first || !second || first.contents !== second.contents || first.owner !== second.owner || first.url !== second.url ||
          first.tabs.length !== second.tabs.length || first.tabs.some(item => !second.tabs.some(other => other.tab === item.tab && other.id === item.id && other.contents === item.contents) || getBrowserTabs().get(item.id) !== item.tab)) return undefined;
      return { tab_ids: first.tabs.map(tab => tab.id), active_tab_id: scope.tabId };
    } catch { return undefined; }
  }

  /** Executable capabilities are deliberately separate from raw method discovery.
   * Tabs/exports/copy/share need their remaining scope/data/result integration. */
  public getTaskToolExecutionCapabilities(scope: BrowserToolScope, tabActivation = false, tabCreation = false, tabSelfClose = false, tabLastReplacement = false, tabTerminalClose = false, pdfExport = false, pageExport = false, clipboardCopy = false, pageShare = false): { schemaVersion: 1; capabilities: BrowserToolCapability[]; scopedTabs?: string[]; terminalWindowClose?: boolean } {
    const raw = this.getTaskToolContractCapabilities(scope);
    if (!isBrowserToolScope(scope)) return { schemaVersion: 1, capabilities: raw.capabilities };
    const rawTabScope = this.scopedTaskTabs(scope);
    const tabScope = rawTabScope && { ...rawTabScope, closable: rawTabScope.closable.filter(id => this.tabTargetIsCurrent(scope, id)), activatable: rawTabScope.activatable.filter(id => this.tabTargetIsCurrent(scope, id)) };
    const selfCloseSurvivor = tabSelfClose ? this.plannedSelfCloseSurvivor(scope) : undefined;
    const lastReplacement = tabSelfClose && tabLastReplacement && this.plannedLastTabReplacement(scope);
    const terminalWindowClose = tabTerminalClose && this.plannedTerminalWindowClose(scope);
    const supported = new Set([...(pageShare&&!this.nativeExports.isPending(this.nativeShareTarget)?['share_page']:[]), ...(clipboardCopy&&typeof clipboard?.readText==='function'&&!this.nativeExports.isPending(clipboard)?['copy_url']:[]), ...(pageExport ? ['save_page'] : []), ...(pdfExport ? ['save_pdf'] : []), ...(tabActivation ? ['tab_activate'] : []), ...(tabCreation ? ['tab_create'] : []), 'tab_close', 'find', 'find_next', 'find_stop', 'zoom_get', 'zoom_set', 'zoom_reset']);
    const contents = getBrowserTabs().get(scope.tab_id)?.view?.webContents;
    const session = findSessionManager.getSession(scope.tab_id);
    const owner = contents && this.taskFindOwners.get(contents);
    const queryDigest = session && createHash('sha256').update(JSON.stringify([session.query, session.matchCase])).digest('hex');
    return { schemaVersion: 1, ...(tabTerminalClose ? { terminalWindowClose } : {}), scopedTabs: [...(selfCloseSurvivor || lastReplacement || terminalWindowClose ? [scope.tab_id] : []), ...((tabActivation ? tabScope?.activatable : tabScope?.closable) ?? [])].slice(0, 8), capabilities: raw.capabilities.map(item => item.available &&
      (!supported.has(item.tool) || (['save_pdf','save_page'].includes(item.tool) && Boolean(contents && this.nativeExports.isPending(contents))) || (item.tool === 'tab_create' && (!rawTabScope || rawTabScope.state.tab_ids.length >= 128)) || (item.tool === 'tab_activate' && !tabScope?.activatable.length) || (item.tool === 'tab_close' && !tabScope?.closable.length && !selfCloseSurvivor && !lastReplacement && !terminalWindowClose) || (item.tool === 'find_next' && (!owner || owner.taskId !== scope.task_id || owner.queryDigest !== queryDigest)))
      ? { ...item, available: false, reason: 'service_unavailable' as const } : item) };
  }

  /** Separate terminal entry: no after-document readback or survivor handover is fabricated. */
  public async executeTerminalWindowTask(request: TerminalWindowTaskExecutionRequest): Promise<TerminalWindowTaskExecutionResult> {
    if (!isBrowserToolPlanningContext(request.context)) throw new Error('Invalid terminal tool context');
    const context = structuredClone(request.context), action = { ...request.action }, scope = context.scope;
    const command = browserToolActionCommand({ action_type: action.actionType, target_id: action.targetId, x: action.x, y: action.y, value: action.value });
    if (command?.tool !== 'tab_close' || command.tab_id !== scope.tab_id) throw new Error('Invalid terminal tool command');
    admitBrowserToolProposal({ schema_version: 1, scope, command }, scope, context.available_tools, context.scoped_tabs);
    let preparationAttempted = false, preparationAccepted = false;
    const live = () => !request.signal?.aborted && (preparationAccepted ? this.tabTargetIsCurrent(scope, scope.tab_id) : this.plannedTerminalWindowClose(scope));
    const current = async () => {
      if (!live()) return false;
      let timer: ReturnType<typeof setTimeout> | undefined, abort: (() => void) | undefined;
      try {
        const accepted = await Promise.race([Promise.resolve().then(request.isCurrent), new Promise<false>(settle => {
          abort = () => settle(false); request.signal?.addEventListener('abort', abort, { once: true });
          timer = setTimeout(() => settle(false), 3000); if (request.signal?.aborted) abort();
        })]);
        return accepted === true && live();
      } finally { if (timer) clearTimeout(timer); if (abort) request.signal?.removeEventListener('abort', abort); }
    };
    if (!await current()) return { status: 'denied', preparationAttempted };
    const receipt = await request.authority.beginNativeToolAction(context, action, request.signal);
    if (!isBrowserToolDispatchReceipt(receipt, { scope, actionId: action.actionId, digest: browserToolCommandDigest(command) }) || !await current()) return { status: 'denied', preparationAttempted };
    const result = await closeLastWindowForTask(scope, receipt, current, async packet => {
      preparationAttempted = true;
      const accepted = await request.prepareTerminalWindow(packet);
      preparationAccepted = true;
      return accepted;
    }, request.signal);
    return { ...result, preparationAttempted };
  }

  /** Host-only task entry, with real scope resolution and a Rust single-use
   * dispatch receipt. It never manufactures a renderer/IPC sender. */
  public async executeTaskTool(request: BrowserTaskToolExecutionRequest): Promise<BrowserTaskToolExecutionResult> {
    if (!isBrowserToolPlanningContext(request.context)) throw new Error('Invalid native tool execution context');
    const context = structuredClone(request.context), action = { ...request.action };
    const expectedZoom = request.expectedZoomBaseline === undefined ? undefined : { ...request.expectedZoomBaseline };
    if (expectedZoom && (Object.keys(expectedZoom).length !== 2 || !Object.hasOwn(expectedZoom, 'factor') || !Object.hasOwn(expectedZoom, 'default_factor') ||
        ![expectedZoom.factor, expectedZoom.default_factor].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0.25 && n <= 5))) throw new Error('Invalid native zoom baseline');
    if (request.document !== undefined && !isNativeDocumentWitness(request.document)) throw new Error('Invalid native document witness');
    const document = request.document ? { ...request.document } : undefined;
    const signal = request.signal, assertCurrent = request.isCurrent, authorize = request.authority.beginNativeToolAction.bind(request.authority);
    const command = browserToolActionCommand({ action_type: action.actionType, target_id: action.targetId, x: action.x, y: action.y, value: action.value });
    if (!command) throw new Error('Invalid native tool execution command');
    admitBrowserToolProposal({ schema_version: 1, scope: context.scope, command }, context.scope, context.available_tools, context.scoped_tabs);
    const digest = browserToolCommandDigest(command), scope = context.scope;
    const filePolicy=command.tool==='save_pdf'?request.pdfExport:command.tool==='save_page'?request.pageExport:command.tool==='copy_url'?request.clipboardCopy:command.tool==='share_page'?request.pageShare:undefined;
    const result = (executionStatus: BrowserTaskToolExecutionResult['executionStatus'], reason: BrowserTaskToolExecutionResult['reason'],
      observation?: BrowserTaskToolExecutionResult['observation']): BrowserTaskToolExecutionResult => ({ schemaVersion: 1, scope: { ...scope }, actionId: action.actionId,
      commandSha256: digest, tool: command.tool, executionStatus, reason, ...(observation ? { observation } : {}) });
    const tab = getBrowserTabs().get(scope.tab_id), contents = tab?.view?.webContents;
    const originalUrl = contents && !contents.isDestroyed() ? contents.getURL() : '';
    let creationStarted = false, lastReplacementStarted = false,nativeExportStarted=false;
    const capabilities = () => this.getTaskToolExecutionCapabilities(scope, command.tool === 'tab_activate', command.tool === 'tab_create' && Boolean(request.prepareCreatedTab), command.tool === 'tab_close' && command.tab_id === scope.tab_id && Boolean(request.prepareSelfCloseDestination && request.commitSelfCloseHandover), command.tool === 'tab_close' && command.tab_id === scope.tab_id && Boolean(request.prepareSelfCloseDestination && request.commitSelfCloseHandover), false, command.tool === 'save_pdf' && Boolean(request.pdfExport && document && signal),command.tool==='save_page'&&Boolean(request.pageExport&&document&&signal),command.tool==='copy_url'&&Boolean(request.clipboardCopy&&document&&signal),command.tool==='share_page'&&Boolean(request.pageShare&&document&&signal));
    const live = () => Boolean(tab && contents && !contents.isDestroyed() && getBrowserTabs().get(scope.tab_id) === tab &&
      tab.view?.webContents === contents && contents.getURL() === originalUrl &&
      ((command.tool === 'tab_create' && creationStarted) || lastReplacementStarted || nativeExportStarted ? this.getTaskToolContractCapabilities(scope) : capabilities()).capabilities.some(item => item.tool === command.tool && item.available));
    const current = async () => {
      if (signal?.aborted) return false;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let onAbort: (() => void) | undefined;
      try {
        const invalidated = new Promise<false>(resolve => {
          timeout = setTimeout(() => resolve(false), 3000);
          onAbort = () => resolve(false); signal?.addEventListener('abort', onAbort, { once: true });
          if (signal?.aborted) resolve(false);
        });
        const accepted = await Promise.race([Promise.resolve().then(assertCurrent), invalidated]);
        return accepted === true && !signal?.aborted && live();
      } finally { if (timeout) clearTimeout(timeout); if (onAbort) signal?.removeEventListener('abort', onAbort); }
    };
    let admitted = false;
    try {
      if (signal?.aborted) return result('cancelled', 'native_execution_cancelled');
      if (!live()) return result('denied', 'native_service_unavailable');
      if (!await current()) return result(signal?.aborted ? 'cancelled' : 'denied', signal?.aborted ? 'native_execution_cancelled' : 'native_context_changed');
      const executionContext = { ...context, available_tools: capabilities().capabilities.filter(item => item.available).map(item => item.tool), scoped_tabs: capabilities().scopedTabs ?? [scope.tab_id] };
      if (['save_pdf','save_page','copy_url','share_page'].includes(command.tool) && (!filePolicy || !document || !signal || !await this.checkPdfPolicy(filePolicy.isAllowed,signal) || !await current())) return result(signal?.aborted?'cancelled':'denied',signal?.aborted?'native_execution_cancelled':'native_context_changed');
      const receipt = await authorize(executionContext, action, signal);
      if (!isBrowserToolDispatchReceipt(receipt, { scope, actionId: action.actionId, digest })) return result('denied', 'native_dispatch_rejected');
      admitted = true;
      if (!await current()) return result(signal?.aborted ? 'cancelled' : 'denied', signal?.aborted ? 'native_execution_cancelled' : 'native_context_changed');
      if (command.tool === 'tab_create') {
        if (!contents || !request.prepareCreatedTab) return result('denied', 'native_service_unavailable');
        // The owned creation may occupy the last inventory slot; do not invalidate it using the pre-creation discovery limit.
        creationStarted = true;
        const created = await createTabForTask(scope, command.url, receipt, current, request.prepareCreatedTab, signal);
        if (created.status === 'denied') return result('denied', 'native_context_changed');
        const target = created.tabId && getBrowserTabs().get(created.tabId)?.view?.webContents;
        if (created.status !== 'dispatched' || !created.tabId || !target || !created.previousTabs) return result('unknown', 'native_effect_uncertain');
        this.activationReadbacks.set(contents, { before: { ...scope }, actionId: action.actionId, digest, targetId: created.tabId, target, tool: 'tab_create', previousTabs: created.previousTabs });
        return result('dispatched', 'native_request_dispatched');
      }
      if (command.tool === 'tab_activate') {
        if (!tab || !contents || command.tab_id === scope.tab_id || !executionContext.scoped_tabs.includes(command.tab_id)) return result('denied', 'native_service_unavailable');
        const target = getBrowserTabs().get(command.tab_id)?.view?.webContents;
        if (!target) return result('denied', 'native_context_changed');
        const status = await activateTabForTask(scope, command.tab_id, receipt, async () => await current() && this.tabTargetIsCurrent(scope, command.tab_id), signal);
        if (status === 'denied') return result('denied', 'native_context_changed');
        this.activationReadbacks.set(contents, { before: { ...scope }, actionId: action.actionId, digest, targetId: command.tab_id, target, tool: 'tab_activate' });
        return result('dispatched', 'native_request_dispatched');
      }
      if (command.tool === 'tab_close' && command.tab_id === scope.tab_id) {
        const plannedSurvivor = this.plannedSelfCloseSurvivor(scope), lastReplacement = this.plannedLastTabReplacement(scope);
        if (!contents || (!plannedSurvivor && !lastReplacement) || !request.prepareSelfCloseDestination || !request.commitSelfCloseHandover) return result('denied', 'native_service_unavailable');
        const commit = async (packet: NativeToolObservation) => {
          if (packet.state.kind !== 'tab_close_handover') throw new Error('Self-close handover inventory missing');
          const survivorId = packet.state.active_tab_id;
          if (!this.tabTargetIsCurrent(scope, scope.tab_id) || (plannedSurvivor && (survivorId !== plannedSurvivor || !this.tabTargetIsCurrent(scope, survivorId)))) throw new Error('Self-close planned context changed');
          const handover = await request.commitSelfCloseHandover!(packet);
          const destination = getBrowserTabs().get(survivorId)?.view?.webContents;
          if (!destination || !isNativeDocumentWitness(handover.document) || !isBrowserTabTransitionReceipt(handover.receipt, { before: scope, actionId: action.actionId, digest, targetTabId: survivorId })) throw new Error('Self-close handover binding changed');
          this.nativeReadbacks.record(destination, scope, action.actionId, digest, 'tab_close', handover.document, { id: scope.tab_id, contents }, undefined, true);
          return { ...handover, isCurrent: async () => this.tabTargetIsCurrent(scope, scope.tab_id) && (!plannedSurvivor || this.tabTargetIsCurrent(scope, survivorId)) && await handover.isCurrent() };
        };
        lastReplacementStarted = lastReplacement;
        const status = lastReplacement
          ? await closeLastTabWithReplacementForTask(scope, receipt, async () => this.tabTargetIsCurrent(scope, scope.tab_id) && await current(), request.prepareSelfCloseDestination, commit, signal)
          : await selfCloseTabForTask(scope, plannedSurvivor!, receipt, current, request.prepareSelfCloseDestination, commit, signal);
        return status === 'denied' ? result('denied', 'native_context_changed') : status === 'dispatched' ? result('dispatched', 'native_request_dispatched') : result('unknown', 'native_effect_uncertain');
      }
      if (command.tool === 'tab_close') {
        if (!tab || !contents || command.tab_id === scope.tab_id || !executionContext.scoped_tabs.includes(command.tab_id)) return result('denied', 'native_service_unavailable');
        const targetContents = getBrowserTabs().get(command.tab_id)?.view?.webContents;
        if (!targetContents) return result('denied', 'native_context_changed');
        this.nativeReadbacks.record(contents, scope, action.actionId, digest, command.tool, document, { id: command.tab_id, contents: targetContents });
        const status = await closeTabForTask(scope, command.tab_id, receipt, async () => await current() && this.tabTargetIsCurrent(scope, command.tab_id), signal);
        if (status === 'denied') return result('denied', 'native_context_changed');
        return result('dispatched', 'native_request_dispatched');
      }
      const invocation = browserPageToolInvocation(command);
      if (!invocation || !tab || !contents) return result('denied', 'native_service_unavailable');
      let currentZoom: { factor: number; default_factor: number } | undefined;
      if (expectedZoom) {
        if (!['zoom_set', 'zoom_reset'].includes(command.tool)) return result('denied', 'native_context_changed');
        currentZoom = this.readTaskZoomBaseline({ profileId: scope.profile_id, tabId: scope.tab_id, windowId: scope.window_id });
        if (signal?.aborted || !currentZoom || Math.abs(currentZoom.factor - expectedZoom.factor) > 0.00001 ||
            Math.abs(currentZoom.default_factor - expectedZoom.default_factor) > 0.00001) return result('denied', 'native_context_changed');
      }
      // Resolve the real task page; call the shared service body directly, not
      // the manual IPC method with a synthetic privileged sender.
      this.nativeReadbacks.record(contents, scope, action.actionId, digest, command.tool, document);
      nativeExportStarted=command.tool==='save_pdf'||command.tool==='save_page'||command.tool==='copy_url'||command.tool==='share_page';
      const response = await this.executeResolvedCommand(invocation.command, { tab, profileId: scope.profile_id, profileDefaultZoom: currentZoom?.default_factor ?? getProfileDefaultZoom(scope.profile_id) }, contents, invocation.payload, filePolicy ? async () => Boolean(await this.checkPdfPolicy(filePolicy.isAllowed,signal) && await current()) : undefined,undefined,signal);
      if (['save_pdf','save_page','copy_url','share_page'].includes(command.tool) && response.status !== 'success' && (response.data as {deliveryUncertain?:boolean} | undefined)?.deliveryUncertain) return result('unknown', 'native_effect_uncertain');
      if (command.tool === 'share_page') {
        const shared = response.data as import('./native_page_share').NativePageShareResult | undefined;
        // A closed OS menu provides no recipient or delivery receipt. Neither
        // the callback nor a future service success may confirm task delivery.
        if (shared?.menuOpened) return result('unknown', 'native_effect_uncertain');
        return result(signal?.aborted ? 'cancelled' : 'failed', signal?.aborted ? 'native_execution_cancelled' : 'native_service_unavailable');
      }
      if (response.status !== 'success') return result(response.status === 'cancelled' ? 'cancelled' : 'failed', response.status === 'cancelled' ? 'native_execution_cancelled' : 'native_service_unavailable');
      // These operations have completed their synchronous effect by now. Own
      // changes may invalidate the old layout; inspect the concrete service result.
      if (contents.isDestroyed() || getBrowserTabs().get(scope.tab_id) !== tab || contents.getURL() !== originalUrl ||
          !this.getTaskToolContractCapabilities(scope).capabilities.some(item => item.tool === command.tool && item.available)) return result('unknown', 'native_effect_uncertain');
      if(command.tool==='copy_url'){
        const receipt=(response.data as {delivery?:ClipboardDelivery}|undefined)?.delivery;
        if(!filePolicy||!document||receipt?.status!=='copied')return result('unknown','native_effect_uncertain');
        const sourceCurrent=this.captureNativeExportSource(contents,tab,contents,getWindowRefForTab(tab.id),scope.profile_id,tab.partition),policy=filePolicy.isAllowed;
        if(!this.nativeReadbacks.setClipboardReader(contents,action.actionId,digest,async readSignal=>readVerifiedNativeClipboard(receipt,
          async()=>!signal?.aborted&&!readSignal?.aborted&&sourceCurrent()&&await this.checkPdfPolicy(policy,readSignal)&&!signal?.aborted&&!readSignal?.aborted&&sourceCurrent()),signal))return result('unknown','native_effect_uncertain');
        return result('dispatched','native_request_dispatched');
      }
      if(command.tool==='save_page'){
        const data=response.data as {delivery?:import('./native_page_delivery').NativePageDelivery}|undefined;
        const expected=({html_complete:'HTMLComplete',html_only:'HTMLOnly',mhtml:'MHTML'}as const)[command.format];
        if(!filePolicy||!document||data?.delivery?.status!=='delivered'||data.delivery.format!==expected)return result('unknown','native_effect_uncertain');
        const receipt=data.delivery,sourceCurrent=this.captureNativeExportSource(contents,tab,contents,getWindowRefForTab(tab.id),scope.profile_id,tab.partition),policy=filePolicy.isAllowed;
        if(!this.nativeReadbacks.setPageReader(contents,action.actionId,digest,command.format,async readSignal=>readVerifiedNativePage(receipt,
          async()=>!signal?.aborted&&!readSignal?.aborted&&sourceCurrent()&&await this.checkPdfPolicy(policy,readSignal)&&!signal?.aborted&&!readSignal?.aborted&&sourceCurrent()),signal))return result('unknown','native_effect_uncertain');
        return result('dispatched','native_request_dispatched');
      }
      if (command.tool === 'save_pdf') {
        const data=response.data as {filePath?:string;delivery?:import('./native_file_delivery').NativeFileDelivery} | undefined;
        if (!request.pdfExport || !document || !data?.filePath || data.delivery?.status!=='delivered') return result('unknown','native_effect_uncertain');
        const filePath=data.filePath,delivery={...data.delivery},sourceCurrent=this.captureNativeExportSource(contents,tab,contents,getWindowRefForTab(tab.id),scope.profile_id,tab.partition);
        const sourcePolicy=request.pdfExport.isAllowed;
        if (!this.nativeReadbacks.setPdfReader(contents,action.actionId,digest,async readSignal => readVerifiedNativeFile(filePath,delivery,
          async()=> !signal?.aborted && !readSignal?.aborted && sourceCurrent() && await this.checkPdfPolicy(sourcePolicy,readSignal) && !signal?.aborted && !readSignal?.aborted && sourceCurrent()), signal)) return result('unknown','native_effect_uncertain');
        return result('dispatched','native_request_dispatched');
      }
      if (['zoom_get', 'zoom_set', 'zoom_reset'].includes(command.tool)) {
        const factor = contents.getZoomFactor();
        if (!Number.isFinite(factor) || factor < 0.25 || factor > 5 || (command.tool === 'zoom_set' && Math.abs(factor - command.factor) > 0.00001)) return result('unknown', 'native_effect_uncertain');
        return result('succeeded', 'native_effect_observed', { kind: 'zoom', factor });
      }
      if (command.tool === 'find_stop') {
        this.taskFindOwners.delete(contents);
        if ((response.data as { stopped?: boolean } | undefined)?.stopped !== true) return result('unknown', 'native_effect_uncertain');
        return result('dispatched', 'native_request_dispatched', { kind: 'find_stop_request', dispatched: true });
      }
      const requestId = (response.data as { requestId?: number } | undefined)?.requestId;
      if (!Number.isSafeInteger(requestId) || (requestId as number) < 0) return result('failed', 'native_service_unavailable');
      this.nativeReadbacks.setRequest(contents, requestId as number);
      if (command.tool === 'find') {
        const session = findSessionManager.getSession(scope.tab_id);
        if (!session) return result('unknown', 'native_effect_uncertain');
        this.taskFindOwners.set(contents, { taskId: scope.task_id, queryDigest: createHash('sha256').update(JSON.stringify([session.query, session.matchCase])).digest('hex') });
      }
      return result('dispatched', 'native_request_dispatched', { kind: 'find_request', requestId: requestId as number });
    } catch {
      if (!admitted && signal?.aborted) return result('cancelled', 'native_execution_cancelled');
      return result(admitted ? 'unknown' : 'denied', admitted ? 'native_effect_uncertain' : 'native_dispatch_rejected');
    }
  }

  private isSameLiveTarget(
    sender: WebContents,
    tab: BrowserTab,
    webContents: WebContents,
    ownerWindow: ReturnType<typeof getWindowRefForTab>,
    profileId: string,
    partition: string | undefined,
  ): boolean {
    if (sender.isDestroyed() || webContents.isDestroyed()) return false;
    const currentTab = getBrowserTabs().get(tab.id);
    const context = windowContextRegistry.getContextForSender(sender);
    if (currentTab !== tab || currentTab.view?.webContents !== webContents ||
      currentTab.profileId !== profileId || currentTab.partition !== partition ||
      context?.id !== profileId || (context.partition !== undefined && context.partition !== partition)) return false;

    const senderWindowId = getTabWindowIdForWebContents(sender);
    if (senderWindowId && tab.windowId && senderWindowId !== tab.windowId) return false;
    if (!ownerWindow || ownerWindow.isDestroyed() || getWindowRefForTab(tab.id) !== ownerWindow) return false;
    return true;
  }

  private async checkPdfPolicy(policy: (() => boolean | Promise<boolean>) | undefined, signal?: AbortSignal): Promise<boolean> {
    if(!policy || signal?.aborted)return false;
    let timer:ReturnType<typeof setTimeout>|undefined,onAbort:(()=>void)|undefined;
    try {
      const retired=new Promise<false>(resolve=>{onAbort=()=>resolve(false);timer=setTimeout(onAbort,3000);signal?.addEventListener('abort',onAbort,{once:true});if(signal?.aborted)onAbort();});
      return await Promise.race([Promise.resolve().then(policy),retired])===true && !signal?.aborted;
    }catch{return false;}
    finally{if(timer)clearTimeout(timer);if(onAbort)signal?.removeEventListener('abort',onAbort);}
  }

  private captureManualExportSource(sender:WebContents,tab:BrowserTab,contents:WebContents,owner:ReturnType<typeof getWindowRefForTab>,profileId:string,partition:string|undefined):()=>boolean {
    const revision=this.agentControlRevision,current=this.captureNativeExportSource(sender,tab,contents,owner,profileId,partition);
    return ()=>revision===this.agentControlRevision&&!this.isAgentControlActive()&&current();
  }

  /** Freeze the document and owner lifecycle before opening the native picker.
   * URL alone cannot distinguish reloads or navigation away and back. */
  private captureNativeExportSource(sender: WebContents, tab: BrowserTab, contents: WebContents,
    owner: ReturnType<typeof getWindowRefForTab>, profileId: string, partition: string | undefined): () => boolean {
    const generation = tab.documentGeneration;
    const lifecycle = windowContextRegistry.getWindowLifecycle(owner);
    let url: string;
    try { url = contents.getURL(); } catch { return () => false; }
    let retired = false;
    const current = () => {
      if (retired) return false;
      try {
        const active = windowContextRegistry.getWindowLifecycle(owner);
        const sourceProfile = windowContextRegistry.getContextForSender(contents);
        const ownerProfile = owner && windowContextRegistry.getContextForSender(owner.webContents);
        const valid = typeof generation === 'number' && Number.isSafeInteger(generation) && generation >= 0 && tab.documentGeneration === generation &&
          contents.getURL() === url && !contents.isLoadingMainFrame() &&
          lifecycle?.state === 'active' && active?.state === 'active' && active.revision === lifecycle.revision &&
          active.ownerProfileId === profileId && active.partition === partition &&
          sourceProfile?.id === profileId && sourceProfile.status === 'active' && sourceProfile.partition === partition &&
          ownerProfile?.id === profileId && ownerProfile.status === 'active' && ownerProfile.partition === partition &&
          this.isSameLiveTarget(sender, tab, contents, owner, profileId, partition);
        if (!valid) retired = true;
        return Boolean(valid);
      } catch { retired = true; return false; }
    };
    return current;
  }

  /**
   * Resolves ProfileContext and active BrowserTab for a given sender or main window.
   */
  public resolveActiveContext(sender?: WebContents | null): {
    tab: BrowserTab;
    profileId: string;
    profileDefaultZoom: number;
  } | null {
    if (!sender || sender.isDestroyed()) return null;
    const context = windowContextRegistry.getContextForSender(sender);
    if (!context) return null;

    const tabs = getBrowserTabs();
    const senderTab = [...tabs.values()].find((tab) => tab.view?.webContents === sender);
    let activeTab = senderTab;
    if (!activeTab) {
      const windowId = getTabWindowIdForWebContents(sender);
      const activeTabId = windowId ? getActiveTabIdForWindow(windowId) : null;
      activeTab = activeTabId ? tabs.get(activeTabId) : undefined;
      if (!activeTab || activeTab.windowId !== windowId) return null;
    }
    if (!activeTab.view || activeTab.view.webContents.isDestroyed() ||
      activeTab.profileId !== context.id || activeTab.partition !== context.partition) return null;

    const profileId = context.id;
    const profileDefaultZoom = getProfileDefaultZoom(profileId);

    return {
      tab: activeTab,
      profileId,
      profileDefaultZoom,
    };
  }

  /**
   * Computes the current ZoomState for a given tab.
   */
  public getZoomState(tab: BrowserTab, profileId: string, profileDefaultZoom = 1.0): ZoomState {
    const webContents = tab.view.webContents;
    const currentFactor = !webContents.isDestroyed() ? (webContents.getZoomFactor ? webContents.getZoomFactor() : 1.0) : 1.0;
    const origin = extractCanonicalOrigin(tab.url) || tab.url || 'about:blank';
    const resolved = zoomStore.resolveEffectiveZoom(profileId, origin, profileDefaultZoom);

    return {
      tabId: tab.id,
      origin,
      zoomFactor: currentFactor,
      zoomPercent: Math.round(currentFactor * 100),
      isDefault: Math.abs(currentFactor - profileDefaultZoom) < 0.01,
      profileDefault: profileDefaultZoom,
      hasOverride: resolved.hasOverride,
    };
  }

  /**
   * Dispatches and executes a page tool command.
   */
  public async executeCommand<T = any>(
    commandId: PageToolCommandId,
    sender?: WebContents | null,
    payload?: any
  ): Promise<CommandResult<T>> {
    const ctx = this.resolveActiveContext(sender);
    if (!ctx) {
      return {
        status: 'error',
        error: 'Nenhuma aba ativa disponível para executar o comando.',
      };
    }

    const { tab } = ctx;

    // Enforce agent control blocking for mutating commands
    const mutatingCommands: PageToolCommandId[] = [
      'zoom-in',
      'zoom-out',
      'zoom-reset',
      'set-zoom',
      'print',
      'print-to-pdf',
      'save-page',
      'copy-url',
      'share-page',
    ];

    if (this.isAgentControlActive() && mutatingCommands.includes(commandId)) {
      return {
        status: 'error',
        error: 'Navegador bloqueado temporariamente pelo agente de IA.',
        tabId: tab.id,
      };
    }

    return this.executeResolvedCommand<T>(commandId, ctx, sender!, payload);
  }

  private async executeResolvedCommand<T = any>(commandId: PageToolCommandId,
    ctx: NonNullable<ReturnType<PageToolsDispatcher['resolveActiveContext']>>, requestContents: WebContents, payload?: any, fileTaskCurrent?: () => Promise<boolean>,nativeExport?:NativeExportLease,exportSignal?:AbortSignal): Promise<CommandResult<T>> {
    const { tab, profileId, profileDefaultZoom } = ctx;
    const webContents = tab.view.webContents;
    const ownerWindow = getWindowRefForTab(tab.id);
    const requestPartition = windowContextRegistry.getContextForSender(requestContents)?.partition;
    if(commandId==='share-page'&&(!nativePageShareAvailable(process.platform,'ShareMenu' in nativeElectron?nativeElectron.ShareMenu:undefined)||payload!==undefined&&(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).length>0)))return {status:'error',error:'O compartilhamento da página atual não está disponível para esta solicitação.',data:{state:'unavailable',menuOpened:false,menuClosed:false,deliveryConfirmed:false}as any,tabId:tab.id};
    if((commandId==='save-page'||commandId==='print-to-pdf'||commandId==='copy-url'||commandId==='share-page')&&!nativeExport){
      if(typeof requestPartition!=='string'||!tab.windowId)return {status:'error',error:'O contexto da operação não está disponível.',tabId:tab.id};
      const source=fileTaskCurrent?this.captureNativeExportSource(requestContents,tab,webContents,ownerWindow,profileId,requestPartition):this.captureManualExportSource(requestContents,tab,webContents,ownerWindow,profileId,requestPartition);
      const completed=await this.nativeExports.run(commandId==='copy-url'?clipboard:commandId==='share-page'?this.nativeShareTarget:webContents,{profileId,partition:requestPartition,windowId:tab.windowId},lease=>this.executeResolvedCommand<T>(commandId,ctx,requestContents,payload,fileTaskCurrent,lease,exportSignal),
        async()=>source()&&(!fileTaskCurrent||await this.checkPdfPolicy(fileTaskCurrent,exportSignal))&&source(),exportSignal);
      if(completed.status==='completed')return completed.value;
      if(completed.status==='unavailable')return {status:exportSignal?.aborted?'cancelled':'error',error:'Uma operação nativa anterior ainda está encerrando ou o escopo está indisponível.',tabId:tab.id};
      return {status:exportSignal?.aborted?'cancelled':'error',error:'A operação foi interrompida ou excedeu o prazo; a entrega não foi confirmada.',data:{deliveryUncertain:true,nativeExportPending:completed.pending}as any,tabId:tab.id};
    }


    switch (commandId) {
      case 'find-in-page': {
        const options: FindInPageOptions = payload || { text: '' };
        const reqId = findSessionManager.startFind(tab.id, webContents, options);
        return {
          status: 'success',
          data: { requestId: reqId } as any,
          tabId: tab.id,
        };
      }

      case 'find-next': {
        const forward = payload?.forward !== false;
        const reqId = findSessionManager.findNext(tab.id, webContents, forward);
        return {
          status: 'success',
          data: { requestId: reqId } as any,
          tabId: tab.id,
        };
      }

      case 'find-previous': {
        const reqId = findSessionManager.findNext(tab.id, webContents, false);
        return {
          status: 'success',
          data: { requestId: reqId } as any,
          tabId: tab.id,
        };
      }

      case 'stop-find': {
        const action = payload?.action || 'clearSelection';
        const stopped = findSessionManager.stopFind(tab.id, webContents, action);
        return {
          status: 'success',
          data: { stopped } as any,
          tabId: tab.id,
        };
      }

      case 'get-zoom': {
        const zoomState = this.getZoomState(tab, profileId, profileDefaultZoom);
        return {
          status: 'success',
          data: zoomState as any,
          tabId: tab.id,
        };
      }

      case 'zoom-in': {
        const currentState = this.getZoomState(tab, profileId, profileDefaultZoom);
        const nextZoom = getNextZoomLevel(currentState.zoomFactor, 'in');
        if (webContents.setZoomFactor) {
          webContents.setZoomFactor(nextZoom);
        }
        zoomStore.setOriginZoom(profileId, tab.url, nextZoom);
        const newState = this.getZoomState(tab, profileId, profileDefaultZoom);
        this.notifyZoomChanged(newState, tab.id);
        return {
          status: 'success',
          data: newState as any,
          tabId: tab.id,
        };
      }

      case 'zoom-out': {
        const currentState = this.getZoomState(tab, profileId, profileDefaultZoom);
        const nextZoom = getNextZoomLevel(currentState.zoomFactor, 'out');
        if (webContents.setZoomFactor) {
          webContents.setZoomFactor(nextZoom);
        }
        zoomStore.setOriginZoom(profileId, tab.url, nextZoom);
        const newState = this.getZoomState(tab, profileId, profileDefaultZoom);
        this.notifyZoomChanged(newState, tab.id);
        return {
          status: 'success',
          data: newState as any,
          tabId: tab.id,
        };
      }

      case 'zoom-reset': {
        zoomStore.removeOriginZoom(profileId, tab.url);
        if (webContents.setZoomFactor) {
          webContents.setZoomFactor(profileDefaultZoom);
        }
        const newState = this.getZoomState(tab, profileId, profileDefaultZoom);
        this.notifyZoomChanged(newState, tab.id);
        return {
          status: 'success',
          data: newState as any,
          tabId: tab.id,
        };
      }

      case 'set-zoom': {
        const zoomLevel = clampZoomLevel(payload?.zoomLevel ?? 1.0);
        if (webContents.setZoomFactor) {
          webContents.setZoomFactor(zoomLevel);
        }
        zoomStore.setOriginZoom(profileId, tab.url, zoomLevel);
        const newState = this.getZoomState(tab, profileId, profileDefaultZoom);
        this.notifyZoomChanged(newState, tab.id);
        return {
          status: 'success',
          data: newState as any,
          tabId: tab.id,
        };
      }

      case 'print': {
        const options: PrintOptions = payload || {};
        return new Promise<CommandResult<T>>((resolve) => {
          if (!webContents || webContents.isDestroyed() || !webContents.print) {
            resolve({
              status: 'error',
              error: 'Página não está disponível para impressão.',
              tabId: tab.id,
            });
            return;
          }

          try {
            webContents.print(
              {
                silent: !!options.silent,
                printBackground: options.printBackground !== false,
                deviceName: options.deviceName,
              },
              (success, failureReason) => {
                const current = this.isSameLiveTarget(requestContents, tab, webContents, ownerWindow, profileId, requestPartition);
                if (!current) {
                  resolve({ status: 'error', error: 'Aba ou janela de origem foi fechada durante a impressão.', tabId: tab.id });
                  return;
                }
                if (success) {
                  resolve({ status: 'success', tabId: tab.id });
                } else if (failureReason === 'cancelled') {
                  resolve({ status: 'cancelled', tabId: tab.id });
                } else {
                  resolve({
                    status: 'error',
                    error: failureReason || 'Falha ao imprimir página.',
                    tabId: tab.id,
                  });
                }
              }
            );
          } catch (err: any) {
            resolve({
              status: 'error',
              error: err?.message || 'Erro inesperado na impressão.',
              tabId: tab.id,
            });
          }
        });
      }

      case 'print-to-pdf': {
        const options: PrintToPdfOptions = payload || {};
        if (!ownerWindow || ownerWindow.isDestroyed()) {
          return { status: 'error', error: 'Janela proprietária indisponível.', tabId: tab.id };
        }

        try {
          const sourceCurrent = fileTaskCurrent ? this.captureNativeExportSource(requestContents, tab, webContents, ownerWindow, profileId, requestPartition) : this.captureManualExportSource(requestContents, tab, webContents, ownerWindow, profileId, requestPartition);
          const exportCurrent=async()=>{try{return (!nativeExport||await nativeExport.current()) && sourceCurrent() && (!fileTaskCurrent || await fileTaskCurrent()) && sourceCurrent();}catch{return false;}};
          const assertExportCurrent=()=>{nativeExport?.assertCurrent();if(exportSignal?.aborted||!sourceCurrent())throw new Error('PDF export source retired before native dispatch');};
          if (!await exportCurrent()) return { status: 'error', error: 'O documento de origem não está disponível para exportação.', tabId: tab.id };

          const { canceled, filePath } = await dialog.showSaveDialog(ownerWindow, {
            title: 'Salvar como PDF',
            defaultPath: `${tab.title || 'pagina'}.pdf`.replace(/[/\\?%*:|"<>]/g, '_'),
            filters: [{ name: 'Documentos PDF', extensions: ['pdf'] }],
          });

          if (canceled || !filePath) {
            return { status: 'cancelled', tabId: tab.id };
          }

          if (!await exportCurrent()) {
            return { status: 'error', error: 'O documento ou contexto de origem mudou antes da captura.', tabId: tab.id };
          }

          assertExportCurrent();nativeExport?.beginNative();
          const pdfBuffer = await webContents.printToPDF({
            landscape: !!options.landscape,
            displayHeaderFooter: !!options.displayHeaderFooter,
            printBackground: options.printBackground !== false,
          });

          if (!await exportCurrent()) {
            return { status: 'error', error: 'O documento ou contexto de origem mudou durante a captura.', tabId: tab.id };
          }

          if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length < 8 || pdfBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
            return { status: 'error', error: 'A captura não produziu um PDF válido.', tabId: tab.id };
          }
          if (fileTaskCurrent && !await isAgentPdfExportArtifactSafe(pdfBuffer)) {
            return { status: 'error', error: 'O PDF gerado continha conteúdo que não pôde ser validado; nenhum arquivo foi salvo.', tabId: tab.id };
          }
          if (!await exportCurrent()) return { status: 'error', error: 'O documento ou contexto de origem mudou durante a verificação do PDF.', tabId: tab.id };
          const delivery = await writeVerifiedNativeFile(filePath, pdfBuffer,
            exportCurrent,assertExportCurrent);
          if (delivery.status !== 'delivered') return { status: 'error',
            error: delivery.committed ? 'O PDF foi gravado, mas o contexto mudou antes da confirmação.' : 'O contexto mudou antes de salvar o PDF.',
            data: { deliveryUncertain: delivery.committed } as any, tabId: tab.id };
          if (!await exportCurrent()) return { status: 'error', error: 'O PDF foi gravado, mas o contexto mudou antes da confirmação.',
            data: { deliveryUncertain: true } as any, tabId: tab.id };
          return { status: 'success', data: { filePath, delivery } as any, tabId: tab.id };
        } catch (err: any) {
          return {
            status: 'error',
            error: err instanceof NativeFileDeliveryError ? 'Não foi possível confirmar a entrega do PDF.' : 'Falha ao gerar PDF.',
            ...(err instanceof NativeFileDeliveryError ? { data: { deliveryUncertain: err.committed } as any } : {}),
            tabId: tab.id,
          };
        }
      }

      case 'save-page': {
        const options: SavePageOptions = payload || {};
        if (options.format !== undefined && !['HTMLOnly','HTMLComplete','MHTML'].includes(options.format)) return {status:'error',error:'Formato de página indisponível.',tabId:tab.id};
        if (!ownerWindow || ownerWindow.isDestroyed()) return {status:'error',error:'Janela proprietária indisponível.',tabId:tab.id};
        try {
          const source=fileTaskCurrent?this.captureNativeExportSource(requestContents,tab,webContents,ownerWindow,profileId,requestPartition):this.captureManualExportSource(requestContents,tab,webContents,ownerWindow,profileId,requestPartition);
          const sourceCurrent=async()=> (!nativeExport||await nativeExport.current())&&source()&&(!fileTaskCurrent||await fileTaskCurrent())&&source();
          const assertExportCurrent=()=>{nativeExport?.assertCurrent();if(exportSignal?.aborted||!source())throw new Error('Page export source retired before native dispatch');};
          if(!await sourceCurrent())return {status:'error',error:'O documento de origem não está disponível para exportação.',tabId:tab.id};
          const requested=options.format;
          const {canceled,filePath}=await dialog.showSaveDialog(ownerWindow,{
            title:'Salvar página como',defaultPath:`${tab.title||'pagina'}.${requested==='MHTML'?'mhtml':'html'}`.replace(/[/\\?%*:|"<>]/g,'_'),
            filters:requested==='MHTML'?[{name:'Arquivo único MHTML',extensions:['mhtml','mht']}]:requested?[{name:requested==='HTMLOnly'?'Somente HTML':'Página Web Completa',extensions:['html','htm']}]:[
              {name:'Página Web Completa',extensions:['html','htm']},{name:'Arquivo único MHTML',extensions:['mhtml','mht']}],
          });
          if(canceled||!filePath)return {status:'cancelled',tabId:tab.id};
          if(!await sourceCurrent())return {status:'error',error:'O documento ou contexto de origem mudou antes da captura.',tabId:tab.id};
          const format:NativePageFormat=requested??(/\.(?:mhtml|mht)$/i.test(filePath)?'MHTML':'HTMLComplete');
          assertExportCurrent();nativeExport?.beginNative();
          const savePage = (source: string, type: NativePageFormat) => webContents.savePage(source, type);
          const delivery = fileTaskCurrent
            ? await saveVerifiedNativePage(filePath, format, savePage, sourceCurrent, assertExportCurrent, isAgentNativePageArtifactSafe)
            : await saveVerifiedNativePage(filePath, format, savePage, sourceCurrent, assertExportCurrent);
          if(delivery.status!=='delivered')return {status:'error',error:'O contexto mudou durante o salvamento da página.',
            data:{deliveryUncertain:delivery.committed||delivery.assetsPublished,documentCommitted:delivery.committed,resourcesPublished:delivery.assetsPublished}as any,tabId:tab.id};
          if(!await sourceCurrent())return {status:'error',error:'A página foi gravada, mas o contexto mudou antes da confirmação.',data:{deliveryUncertain:true,documentCommitted:true,resourcesPublished:delivery.assetFiles>0}as any,tabId:tab.id};
          return {status:'success',data:{filePath,format,delivery}as any,tabId:tab.id};
        }catch(error){
          const uncertain=error instanceof NativePageDeliveryError&&(error.committed||error.assetsPublished);
          return {status:'error',error:uncertain?'A entrega da página não pôde ser confirmada; arquivos podem ter sido gravados.':'Não foi possível salvar a página.',
            ...(error instanceof NativePageDeliveryError?{data:{deliveryUncertain:uncertain,documentCommitted:error.committed,resourcesPublished:error.assetsPublished}as any}:{}),tabId:tab.id};
        }
      }

      case 'copy-url': {
        const currentUrl=fileTaskCurrent?webContents.getURL():tab.snapshot?.committedUrl||tab.snapshot?.displayUrl||tab.url;
        if(!currentUrl)return {status:'error',error:'Nenhuma URL válida para copiar.',tabId:tab.id};
        const source=fileTaskCurrent?this.captureNativeExportSource(requestContents,tab,webContents,ownerWindow,profileId,requestPartition):()=>!webContents.isDestroyed();
        nativeExport?.beginNative();
        const delivery=await copyVerifiedNativeUrl(currentUrl,clipboard,async()=>(!nativeExport||await nativeExport.current())&&source()&&(!fileTaskCurrent||await fileTaskCurrent())&&source(),fileTaskCurrent?'public':'manual',()=>{nativeExport?.assertCurrent();if(!source())throw new Error('Clipboard source retired before native write');});
        if(delivery.status!=='copied')return {status:'error',error:'Não foi possível confirmar a cópia da URL.',data:{deliveryUncertain:delivery.written}as any,tabId:tab.id};
        return {status:'success',data:{...(fileTaskCurrent?{}:{url:currentUrl}),delivery}as any,tabId:tab.id};
      }

      case 'share-page': {
        if(!ownerWindow||ownerWindow.isDestroyed()||!nativeExport)return {status:'error',error:'A janela de compartilhamento não está disponível.',tabId:tab.id};
        const source=fileTaskCurrent?this.captureNativeExportSource(requestContents,tab,webContents,ownerWindow,profileId,requestPartition):this.captureManualExportSource(requestContents,tab,webContents,ownerWindow,profileId,requestPartition);
        const shared=await openNativePageShare(webContents.getURL(),ownerWindow,url=>new nativeElectron.ShareMenu({urls:[url]}),nativeExport,()=>{if(exportSignal?.aborted||!source())throw new Error('Share source retired before native dispatch');});
        return {status:'error',error:shared.state==='closed_unconfirmed'?'O menu de compartilhamento foi fechado. O sistema não informou se houve entrega.':'Não foi possível confirmar o resultado do compartilhamento.',data:shared as any,tabId:tab.id};
      }

      default:
        return {
          status: 'error',
          error: `Comando não reconhecido: ${commandId}`,
          tabId: tab.id,
        };
    }
  }

  /**
   * Applies the resolved effective zoom factor whenever a tab finishes navigation.
   */
  public applyEffectiveZoom(tab: BrowserTab, profileId: string): void {
    if (!tab.view || tab.view.webContents.isDestroyed()) return;

    try {
      const profileDefaultZoom = getProfileDefaultZoom(profileId);
      const origin = extractCanonicalOrigin(tab.url);
      const resolved = zoomStore.resolveEffectiveZoom(profileId, origin, profileDefaultZoom);

      if (tab.view.webContents.setZoomFactor) {
        tab.view.webContents.setZoomFactor(resolved.zoomLevel);
      }
    } catch (err) {
      console.warn('[PageTools] Error applying effective zoom:', safeAgentFailure(err));
    }
  }

  /**
   * Attaches find, zoom, context menu, and shortcut listeners to a BrowserTab's webContents.
   */
  public attachTabEventListeners(tab: BrowserTab, profileId: string): void {
    const webContents = tab.view?.webContents;
    if (!webContents || (typeof webContents.isDestroyed === 'function' && webContents.isDestroyed())) {
      return;
    }

    // 1. Found in page events
    webContents.on('found-in-page', (_event, result) => {
      const findResult = findSessionManager.handleFoundInPage(tab.id, result);
      if (findResult) {
        const ownerWindow = getWindowRefForTab(tab.id);
        if (ownerWindow && !ownerWindow.isDestroyed()) {
          ownerWindow.webContents.send('page-tools:find-result', findResult);
        }
      }
    });

    // 2. Context menu events
    webContents.on('context-menu', (_event, params) => {
      const ownerWindow = getWindowRefForTab(tab.id);
      if (!ownerWindow || ownerWindow.isDestroyed()) return;
      const menu = buildNativeContextMenu(ownerWindow, webContents, params);
      menu.popup({ window: ownerWindow, x: params.x, y: params.y });
    });

    // 3. Navigation lifecycle -> cleanup find and reapply effective zoom
    webContents.on('did-navigate', () => {
      findSessionManager.stopFind(tab.id, webContents, 'clearSelection');
      this.applyEffectiveZoom(tab, profileId);
    });
    webContents.on('did-navigate-in-page', () => {
      this.applyEffectiveZoom(tab, profileId);
    });

    // 4. Shortcut interception via before-input-event
    webContents.on('before-input-event', (event, input: Input) => {
      if (input.type !== 'keyDown') return;

      const isMac = process.platform === 'darwin';
      const cmdOrCtrl = isMac ? input.meta : input.control;
      const key = input.key.toLowerCase();

      // Ctrl/Cmd + F -> Open find in page
      if (cmdOrCtrl && !input.alt && key === 'f') {
        event.preventDefault();
        const ownerWindow = getWindowRefForTab(tab.id);
        if (ownerWindow && !ownerWindow.isDestroyed()) {
          ownerWindow.webContents.send('page-tools:open-find');
        }
        return;
      }

      // Ctrl/Cmd + Plus / Equals -> Zoom In
      if (cmdOrCtrl && !input.alt && (key === '+' || key === '=' || key === 'add')) {
        event.preventDefault();
        this.executeCommand('zoom-in', webContents);
        return;
      }

      // Ctrl/Cmd + Minus -> Zoom Out
      if (cmdOrCtrl && !input.alt && (key === '-' || key === 'subtract' || key === '_')) {
        event.preventDefault();
        this.executeCommand('zoom-out', webContents);
        return;
      }

      // Ctrl/Cmd + 0 -> Reset Zoom
      if (cmdOrCtrl && !input.alt && key === '0') {
        event.preventDefault();
        this.executeCommand('zoom-reset', webContents);
        return;
      }

      // Ctrl/Cmd + P -> Print
      if (cmdOrCtrl && !input.alt && key === 'p') {
        event.preventDefault();
        this.executeCommand('print', webContents);
        return;
      }

      // Ctrl/Cmd + S -> Save Page
      if (cmdOrCtrl && !input.alt && key === 's') {
        event.preventDefault();
        this.executeCommand('save-page', webContents);
        return;
      }

      // Escape -> Close find if active
      if (key === 'escape' && !cmdOrCtrl && !input.alt && !input.shift) {
        if (findSessionManager.getActiveFindTabId() === tab.id) {
          event.preventDefault();
          findSessionManager.stopFind(tab.id, webContents, 'clearSelection');
          const ownerWindow = getWindowRefForTab(tab.id);
          if (ownerWindow && !ownerWindow.isDestroyed()) {
            ownerWindow.webContents.send('page-tools:close-find');
          }
        }
      }
    });
  }

  public notifyZoomChanged(state: ZoomState, tabId: string): void {
    const ownerWindow = getWindowRefForTab(tabId);
    if (ownerWindow && !ownerWindow.isDestroyed()) {
      ownerWindow.webContents.send('page-tools:zoom-changed', state);
    }
  }
}

export const pageToolsDispatcher = new PageToolsDispatcher();

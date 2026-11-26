import { browserToolCommandDigest, browserToolActionCommand, BROWSER_TOOL_IDS, type BrowserToolPlanningContext } from '../tools/browser_task_contracts';
import { findSessionManager } from '../tools/find_session';
import type { SidecarAction } from '../core/rust_sidecar_client';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockClipboard, mockDialog } = vi.hoisted(() => ({
  mockClipboard: {
    writeText: vi.fn(),
    readText: vi.fn(() => ''),
  },
  mockDialog: {
    showSaveDialog: vi.fn(),
  },
}));

vi.mock('electron', () => ({
  clipboard: mockClipboard,
  dialog: mockDialog,
  app: {
    getPath: vi.fn(() => '/tmp/fake-user-data'),
    isReady: vi.fn(() => true),
  },
  safeStorage: {
    isAsyncEncryptionAvailable: vi.fn(async () => false),
    encryptStringAsync: vi.fn(async () => Buffer.from('cipher')),
    decryptStringAsync: vi.fn(async () => ({ result: 'cipher', shouldReEncrypt: false })),
  },
}));

import { pageToolsDispatcher, PageToolsDispatcher } from '../tools/page_tools_dispatcher';
import { zoomStore } from '../tools/zoom_store';
import {
  ZOOM_LEVELS,
  DEFAULT_ZOOM_LEVEL,
  clampZoomLevel,
  getNextZoomLevel,
  extractCanonicalOrigin,
} from '../tools/types';
import * as tabsModule from '../main/tabs';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { clipboard } from 'electron';

describe('Page Tools Prerequisites and Contracts (Task 1)', () => {
  it('discovers scoped task contracts without dispatching or bypassing active agent control', async () => {
    const contents = { isDestroyed: () => false, getURL: vi.fn(), getZoomFactor: vi.fn(() => 1), setZoomFactor: vi.fn(),
      findInPage: vi.fn(), stopFindInPage: vi.fn(), savePage: vi.fn(), printToPDF: vi.fn() };
    const owner = { isDestroyed: () => false, webContents: {} };
    const tab: any = { id: 'native-tab', profileId: 'profile-a', partition: 'persist:a', windowId: 'window-a', url: 'https://example.test', view: { webContents: contents } };
    const scope = { task_id: 'task', profile_id: 'profile-a', window_id: 'window-a', tab_id: tab.id, objective_revision: 1, generation: 1, observation_fingerprint: 'a'.repeat(64) };
    const tabs = vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[tab.id, tab]]) as any);
    const windows = vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(owner as any);
    const context = vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'profile-a', partition: 'persist:a', status: 'active' } as any);
    const lifecycle = vi.spyOn(windowContextRegistry, 'getWindowLifecycle').mockReturnValue({ state: 'active', ownerProfileId: 'profile-a', partition: 'persist:a', revision: 1 });
    pageToolsDispatcher.setAgentStatus(true, 'AI');
    try {
      const discovered = pageToolsDispatcher.getTaskToolContractCapabilities(scope);
      expect(discovered.executionReady).toBe(false);
      expect(discovered.capabilities.find(capability => capability.tool === 'zoom_set')?.available).toBe(true);
      expect(discovered.capabilities.find(capability => capability.tool === 'share_page')?.available).toBe(false);
      expect(pageToolsDispatcher.getTaskToolContractCapabilities({ ...scope, window_id: 'foreign' }).capabilities.every(capability => !capability.available)).toBe(true);
      expect(pageToolsDispatcher.getTaskToolContractCapabilities({ ...scope, profile_id: 'foreign' }).capabilities.every(capability => !capability.available)).toBe(true);
      lifecycle.mockReturnValueOnce({ state: 'closing', ownerProfileId: 'profile-a', partition: 'persist:a', revision: 2 });
      expect(pageToolsDispatcher.getTaskToolContractCapabilities(scope).capabilities.every(capability => !capability.available)).toBe(true);
      const result = await pageToolsDispatcher.executeCommand('set-zoom', contents as any, { zoomLevel: 1.25 });
      expect(result.status).toBe('error'); expect(result.error).toContain('bloqueado');
      for (const callback of [contents.getURL, contents.setZoomFactor, contents.findInPage, contents.savePage, contents.printToPDF, mockClipboard.writeText, mockDialog.showSaveDialog]) expect(callback).not.toHaveBeenCalled();
    } finally {
      pageToolsDispatcher.setAgentStatus(false, 'USER'); tabs.mockRestore(); windows.mockRestore(); context.mockRestore(); lifecycle.mockRestore();
    }
  });
  beforeEach(() => {
    vi.clearAllMocks();
    zoomStore.clearCache();
    pageToolsDispatcher.setAgentStatus(false, 'USER');
  });

  it('1.1: defines zoom levels correctly covering 25% to 500%', () => {
    expect(ZOOM_LEVELS).toBeDefined();
    expect(ZOOM_LEVELS[0]).toBe(0.25);
    expect(ZOOM_LEVELS[ZOOM_LEVELS.length - 1]).toBe(5.0);
    expect(DEFAULT_ZOOM_LEVEL).toBe(1.0);
    expect(ZOOM_LEVELS).toContain(1.0);

    // Zoom-in navigation
    expect(getNextZoomLevel(1.0, 'in')).toBe(1.1);
    expect(getNextZoomLevel(5.0, 'in')).toBe(5.0); // max clamp

    // Zoom-out navigation
    expect(getNextZoomLevel(1.0, 'out')).toBe(0.9);
    expect(getNextZoomLevel(0.25, 'out')).toBe(0.25); // min clamp
  });

  it('1.2: executes safe CommandResult envelope structure', async () => {
    const mockTab: any = {
      id: 'tab-123',
      profileId: 'profile-a',
      url: 'https://example.com',
      snapshot: { committedUrl: 'https://example.com' },
      view: {
        webContents: {
          isDestroyed: () => false,
          getZoomFactor: () => 1.0,
          setZoomFactor: vi.fn(),
        },
      },
    };

    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({
      id: 'profile-a',
      name: 'Profile A',
      isDefault: true,
    } as any);

    const result = await pageToolsDispatcher.executeCommand('get-zoom', mockTab.view.webContents);
    expect(result).toBeDefined();
    expect(result.status).toBe('success');
    expect(result.data).toBeDefined();
    expect(result.data?.zoomFactor).toBe(1.0);
    expect(result.tabId).toBe('tab-123');
  });

  it('1.3: enforces agent-control blocking policy for mutating commands', async () => {
    const mockTab: any = {
      id: 'tab-123',
      profileId: 'profile-a',
      url: 'https://example.com/page',
      snapshot: { committedUrl: 'https://example.com/page' },
      view: {
        webContents: {
          isDestroyed: () => false,
          getZoomFactor: () => 1.0,
          setZoomFactor: vi.fn(),
          print: vi.fn(),
        },
      },
    };

    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({
      id: 'profile-a',
      name: 'Profile A',
      isDefault: true,
    } as any);

    // Set agent control to active
    pageToolsDispatcher.setAgentStatus(true, 'AI');

    // Mutating command should be blocked
    const zoomInRes = await pageToolsDispatcher.executeCommand('zoom-in', mockTab.view.webContents);
    expect(zoomInRes.status).toBe('error');
    expect(zoomInRes.error).toContain('bloqueado temporariamente pelo agente');

    const printRes = await pageToolsDispatcher.executeCommand('print', mockTab.view.webContents);
    expect(printRes.status).toBe('error');
    expect(printRes.error).toContain('bloqueado temporariamente pelo agente');

    // Clipboard copy mutates shared OS state and must not race the agent.
    const copyRes = await pageToolsDispatcher.executeCommand('copy-url', mockTab.view.webContents);
    expect(copyRes.status).toBe('error');
    expect(copyRes.error).toContain('bloqueado temporariamente pelo agente');
    expect(mockClipboard.writeText).not.toHaveBeenCalled();
  });

  it('resolves toolbar page tools to the active tab of the sender window', async () => {
    const sender = { isDestroyed: () => false } as any;
    const tabA: any = {
      id: 'tab-window-a', windowId: 'window-a', profileId: 'profile-a', partition: 'persist:a',documentGeneration:1,
      url: 'https://profile-a.test/draft', snapshot: { committedUrl: 'https://profile-a.test/committed' },
      view: { webContents: { isDestroyed: () => false,getURL:()=> 'https://profile-a.test/committed',isLoadingMainFrame:()=>false } },
    };
    const tabB: any = {
      id: 'tab-window-b', windowId: 'window-b', profileId: 'profile-b', partition: 'persist:b',
      url: 'https://profile-b.test/private', snapshot: { committedUrl: 'https://profile-b.test/private' },
      view: { webContents: { isDestroyed: () => false } },
    };
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[tabA.id, tabA], [tabB.id, tabB]]) as any);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-a');
    vi.spyOn(tabsModule, 'getActiveTabIdForWindow').mockReturnValue('tab-window-a');
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({
      id: 'profile-a', partition: 'persist:a',
    } as any);

    const owner={isDestroyed:()=>false,webContents:{}};
    vi.spyOn(tabsModule,'getWindowRefForTab').mockReturnValue(owner as any);
    vi.spyOn(windowContextRegistry,'getWindowLifecycle').mockReturnValue({state:'active',revision:1,ownerProfileId:'profile-a',partition:'persist:a'});
    vi.spyOn(windowContextRegistry,'getContextForSender').mockReturnValue({id:'profile-a',partition:'persist:a',status:'active'}as any);
    mockClipboard.readText.mockReturnValue('https://profile-a.test/committed');
    expect(pageToolsDispatcher.resolveActiveContext(sender)?.tab).toBe(tabA);
    const result = await pageToolsDispatcher.executeCommand('copy-url', sender);
    expect(result.status).toBe('success');
    expect(clipboard.writeText).toHaveBeenCalledWith('https://profile-a.test/committed');
    expect(clipboard.writeText).not.toHaveBeenCalledWith('https://profile-b.test/private');
  });

  it('1.4 & 1.5: canonical origin and zoom step math contracts', () => {
    expect(extractCanonicalOrigin('https://Sub.Domain.COM:8080/path?q=1#frag')).toBe('https://sub.domain.com:8080');
    expect(extractCanonicalOrigin('http://localhost:3000')).toBe('http://localhost:3000');
    expect(extractCanonicalOrigin('oyvyo://newtab')).toBeNull();
    expect(extractCanonicalOrigin('about:blank')).toBeNull();
    expect(extractCanonicalOrigin('javascript:alert(1)')).toBeNull();

    expect(clampZoomLevel(0.1)).toBe(0.25);
    expect(clampZoomLevel(10.0)).toBe(5.0);
  });
});

describe('native task service execution boundary', () => {
  async function fixture() {
    findSessionManager.clearAll();
    let factor = 1, lifecycleState = 'active';
    const contents = { isDestroyed: () => false, getURL: () => 'https://example.test/', getZoomFactor: () => factor,
      setZoomFactor: vi.fn((next: number) => { factor = next; }), findInPage: vi.fn(() => 1), stopFindInPage: vi.fn(), savePage: vi.fn(), printToPDF: vi.fn() };
    const owner = { isDestroyed: () => false, webContents: { send: vi.fn() } };
    const tab: any = { id: 'native-exec-tab', profileId: 'profile-exec', partition: 'persist:exec', windowId: 'window-exec', url: 'https://example.test/', view: { webContents: contents } };
    const scope = { task_id: 'task-exec', profile_id: tab.profileId, window_id: tab.windowId, tab_id: tab.id, objective_revision: 1, generation: 1, observation_fingerprint: 'a'.repeat(64) };
    const context = { scope, available_tools: [...BROWSER_TOOL_IDS], scoped_tabs: [tab.id] };
    const action = { actionId: 'native-exec-1', actionType: 'native_tool', value: JSON.stringify({ tool: 'zoom_set', factor: 1.25 }) };
    const spies = [vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[tab.id, tab]]) as any),
      vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(owner as any),
      vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: tab.profileId, partition: tab.partition, status: 'active' } as any),
      vi.spyOn(windowContextRegistry, 'getWindowLifecycle').mockImplementation(() => ({ state: lifecycleState, ownerProfileId: tab.profileId, partition: 'persist:exec', revision: 1 } as any)),
      vi.spyOn(zoomStore, 'setOriginZoom').mockImplementation((_profile, _url, next) => next),
      vi.spyOn(zoomStore, 'removeOriginZoom').mockImplementation(() => undefined)];
    const dispatcher = new PageToolsDispatcher(); dispatcher.setAgentStatus(true, 'AI');
    const receipt = (input: BrowserToolPlanningContext, command: SidecarAction) => ({ schema_version: 1 as const, scope: { ...input.scope }, action_id: command.actionId,
      command_sha256: browserToolCommandDigest(browserToolActionCommand({ action_type: command.actionType, value: command.value })!), dispatch_authorized: true as const });
    const authority = { beginNativeToolAction: vi.fn(async (input: BrowserToolPlanningContext, command: SidecarAction) => receipt(input, command)) };
    return { contents, owner, tab, scope, context, action, dispatcher, authority, receipt, findSessionManager,
      closeWindow: () => { lifecycleState = 'closing'; }, cleanup: () => { findSessionManager.clearAll(); for (const spy of spies) spy.mockRestore(); } };
  }
  it('executes scoped zoom through the same service while preserving the manual busy guard', async () => {
    const f = await fixture();
    try {
      expect((await f.dispatcher.executeCommand('set-zoom', f.contents as any, { zoomLevel: 2 })).status).toBe('error');
      expect(f.contents.setZoomFactor).not.toHaveBeenCalled();
      const result = await f.dispatcher.executeTaskTool({ context: f.context, action: f.action, authority: f.authority, isCurrent: () => true });
      expect(result).toMatchObject({ executionStatus: 'succeeded', observation: { kind: 'zoom', factor: 1.25 } });
      expect(f.contents.setZoomFactor).toHaveBeenCalledExactlyOnceWith(1.25);
      expect(f.authority.beginNativeToolAction).toHaveBeenCalledTimes(1);
      expect(f.authority.beginNativeToolAction.mock.calls[0][0].available_tools).not.toContain('copy_url');
      expect((await f.dispatcher.executeCommand('set-zoom', f.contents as any, { zoomLevel: 2 })).status).toBe('error');
      expect(f.contents.setZoomFactor).toHaveBeenCalledTimes(1);
    } finally { f.cleanup(); }
  });
  it.each(['before', 'after', 'window', 'partition', 'view', 'authority', 'receipt', 'abort'])('prevents service effects when %s invalidates dispatch', async mutation => {
    const f = await fixture();
    try {
      let checks = 0;
      const controller = new AbortController(); if (mutation === 'abort') controller.abort();
      f.authority.beginNativeToolAction.mockImplementation(async (input, action) => {
        if (mutation === 'window') f.closeWindow();
        if (mutation === 'partition') f.tab.partition = 'persist:foreign';
        if (mutation === 'view') f.tab.view = { webContents: { ...f.contents } };
        if (mutation === 'authority') throw new Error('Private provider error must not be reflected');
        const receipt = f.receipt(input, action); if (mutation === 'receipt') receipt.command_sha256 = 'b'.repeat(64);
        return receipt;
      });
      const result = await f.dispatcher.executeTaskTool({ context: f.context, action: f.action, authority: f.authority, signal: controller.signal,
        isCurrent: () => { checks++; return mutation !== 'before' && !(mutation === 'after' && checks > 1); } });
      expect(['denied', 'cancelled']).toContain(result.executionStatus);
      expect(f.contents.setZoomFactor).not.toHaveBeenCalled();
      expect(JSON.stringify(result)).not.toContain('Private provider error');
      if (['before', 'abort'].includes(mutation)) expect(f.authority.beginNativeToolAction).not.toHaveBeenCalled();
    } finally { f.cleanup(); }
  });
  it('accepts Chromium request zero without claiming the find effect confirmed', async () => {
    const f = await fixture();
    try {
      f.contents.findInPage.mockReturnValue(0);
      const result = await f.dispatcher.executeTaskTool({ context: f.context, action: { ...f.action, value: JSON.stringify({ tool: 'find', text: 'Public', match_case: false }) }, authority: f.authority, isCurrent: () => true });
      expect(result).toMatchObject({ executionStatus: 'dispatched', observation: { kind: 'find_request', requestId: 0 } });
    } finally { f.cleanup(); }
  });
  it('releases a hung observation check on cancellation without consuming dispatch', async () => {
    const f = await fixture();
    try {
      const controller = new AbortController();
      const pending = f.dispatcher.executeTaskTool({ context: f.context, action: f.action, authority: f.authority, signal: controller.signal, isCurrent: () => new Promise<boolean>(() => undefined) });
      await Promise.resolve(); controller.abort();
      expect(await pending).toMatchObject({ executionStatus: 'cancelled', reason: 'native_execution_cancelled' });
      expect(f.authority.beginNativeToolAction).not.toHaveBeenCalled(); expect(f.contents.setZoomFactor).not.toHaveBeenCalled();
    } finally { f.cleanup(); }
  });
  it('reports cancellation while awaiting authority without dispatching the service', async () => {
    const f = await fixture();
    try {
      const controller = new AbortController();
      f.authority.beginNativeToolAction.mockImplementation(async () => { controller.abort(); throw new DOMException('Request cancelled', 'AbortError'); });
      const result = await f.dispatcher.executeTaskTool({ context: f.context, action: f.action, authority: f.authority, signal: controller.signal, isCurrent: () => true });
      expect(result).toMatchObject({ executionStatus: 'cancelled', reason: 'native_execution_cancelled' });
      expect(f.contents.setZoomFactor).not.toHaveBeenCalled();
    } finally { f.cleanup(); }
  });
  it('uses a defensive action and scope snapshot while caller data changes in flight', async () => {
    const f = await fixture();
    try {
      f.authority.beginNativeToolAction.mockImplementation(async (context, action) => {
        f.action.value = JSON.stringify({ tool: 'zoom_set', factor: 4 }); f.context.scope.window_id = 'foreign';
        return f.receipt(context, action);
      });
      const result = await f.dispatcher.executeTaskTool({ context: f.context, action: f.action, authority: f.authority, isCurrent: () => true });
      expect(result).toMatchObject({ executionStatus: 'succeeded', scope: { window_id: 'window-exec' }, observation: { kind: 'zoom', factor: 1.25 } });
      expect(f.contents.setZoomFactor).toHaveBeenCalledExactlyOnceWith(1.25);
    } finally { f.cleanup(); }
  });
  it('retains uncertainty when native stop throws and does not reflect private diagnostics', async () => {
    const f = await fixture(); const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      f.contents.stopFindInPage.mockImplementation(() => { throw new Error('Private find query'); });
      const result = await f.dispatcher.executeTaskTool({ context: f.context, action: { ...f.action, value: JSON.stringify({ tool: 'find_stop', keep_selection: false }) }, authority: f.authority, isCurrent: () => true });
      expect(result).toMatchObject({ executionStatus: 'unknown', reason: 'native_effect_uncertain' });
      expect(JSON.stringify([result, warnings.mock.calls])).not.toContain('Private find query');
    } finally { warnings.mockRestore(); f.cleanup(); }
  });
  it('keeps exports unavailable until their data/destination integration is complete', async () => {
    const f = await fixture();
    try {
      for (const tool of ['copy_url', 'save_pdf', 'share_page', 'tab_close'] as const) {
        const command = tool === 'save_pdf' ? { tool, landscape: false, print_background: true } : tool === 'tab_close' ? { tool, tab_id: f.tab.id } : { tool };
        const result = await f.dispatcher.executeTaskTool({ context: f.context, action: { ...f.action, value: JSON.stringify(command) }, authority: f.authority, isCurrent: () => true });
        expect(result).toMatchObject({ executionStatus: 'denied', reason: 'native_service_unavailable' });
      }
      expect(f.authority.beginNativeToolAction).not.toHaveBeenCalled();
      expect(mockClipboard.writeText).not.toHaveBeenCalled(); expect(mockDialog.showSaveDialog).not.toHaveBeenCalled();
    } finally { f.cleanup(); }
  });
  it('owns find continuations by task and query, reporting only dispatch until browser match evidence', async () => {
    const f = await fixture();
    try {
      const execute = (command: unknown, context = f.context) => f.dispatcher.executeTaskTool({ context, action: { ...f.action, value: JSON.stringify(command) }, authority: f.authority, isCurrent: () => true });
      expect((await execute({ tool: 'find_next', forward: true })).executionStatus).toBe('denied');
      expect(await execute({ tool: 'find', text: 'Public fixture', match_case: false })).toMatchObject({ executionStatus: 'dispatched', observation: { kind: 'find_request', requestId: 1 } });
      expect((await execute({ tool: 'find_next', forward: false })).executionStatus).toBe('dispatched');
      const count = f.contents.findInPage.mock.calls.length;
      expect((await execute({ tool: 'find_next', forward: true }, { ...f.context, scope: { ...f.scope, task_id: 'another-task' } })).executionStatus).toBe('denied');
      f.findSessionManager.getSession(f.tab.id)!.query = 'Different manual query';
      expect((await execute({ tool: 'find_next', forward: true })).executionStatus).toBe('denied');
      expect(f.contents.findInPage).toHaveBeenCalledTimes(count);
      expect(await execute({ tool: 'find_stop', keep_selection: false })).toMatchObject({ executionStatus: 'dispatched', observation: { kind: 'find_stop_request', dispatched: true } });
    } finally { f.cleanup(); }
  });
});

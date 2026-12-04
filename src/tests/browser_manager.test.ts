import { EventEmitter } from 'node:events';
import {crc32} from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserManager } from '../core/browser_manager';
import { AgentInputInterruptedError, beginAgentInputFence } from '../core/agent_input_fence';

describe('live agent source scope', () => {
  it('only attributes a matching top-frame redirect chain to the selected anchor', () => {
    const origin = 'https://catalog.example/edition';
    const final = 'https://publisher.example/editions/42';
    const contents = Object.assign(new EventEmitter(), { isDestroyed: () => false, getURL: () => final });
    const manager = new BrowserManager();
    Object.assign(manager, { currentTabId: 'catalog' });
    manager.setActiveTabProvider(() => ({ tabId: 'catalog', webContents: contents }));
    const witness = manager.watchSelectedLink(origin)!;
    const start = (url: string) => contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url });
    const redirect = (isMainFrame: boolean) => contents.emit('did-redirect-navigation', { isMainFrame, isSameDocument: false, url: final });
    start(origin);
    redirect(false);
    contents.emit('did-navigate', {}, final);
    expect(witness.matches(final)).toBe(false);
    start(origin);
    redirect(true);
    contents.emit('did-navigate', {}, final);
    expect(witness.matches(final)).toBe(true);
    start('https://unrelated.example/');
    contents.emit('did-navigate', {}, final);
    expect(witness.matches(final)).toBe(false);
    witness.close();
    expect(contents.eventNames()).toEqual([]);
  });

  it('rejects direct CDP retargets outside the task pin and permits an explicit task transfer', async () => {
    const manager = new BrowserManager();
    const provider = vi.fn((tabId?: string) => ({ webContents: { isDestroyed: () => false }, tabId: tabId ?? 'selected' }));
    manager.setActiveTabProvider(provider);

    expect(manager.pinTaskTarget('task-tab')).toBe(true);
    await expect(manager.attachToTab('selected')).resolves.toBeUndefined();
    expect(provider).not.toHaveBeenCalled();

    expect(manager.transferTaskTarget('task-tab', 'task-created-tab')).toBe(true);
    await expect(manager.attachToTab('task-tab')).resolves.toBeUndefined();
    expect(provider).not.toHaveBeenCalled();

    manager.releaseTaskTarget('task-created-tab');
    await manager.attachToTab('selected');
    expect(provider).toHaveBeenCalledWith('selected');
  });

  it.each(['live', 'no-client', 'detached', 'destroyed', 'wrong-tab', 'wrong-profile', 'adapter-tab', 'getter-error'])('checks physical attachment independently of remembered IDs: %s', mode => {
    const manager = new BrowserManager();
    const contents = { isDestroyed: () => mode === 'destroyed' };
    const adapter = { isAttached: () => { if (mode === 'getter-error') throw new Error('Retired getter'); return mode !== 'detached'; },
      getAttachedTabId: () => mode === 'adapter-tab' ? 'other' : 'tab', getAttachedWebContents: () => contents };
    Object.assign(manager as any, { client: mode === 'no-client' ? undefined : adapter, debuggerAdapter: adapter,
      currentTabId: mode === 'wrong-tab' ? 'other' : 'tab', currentProfileContext: { id: mode === 'wrong-profile' ? 'other' : 'profile' } });
    expect(manager.isAgentScopeCurrent({ profileId: 'profile', tabId: 'tab' })).toBe(mode === 'live');
  });
  it('requires a current external target and client in external CDP mode', () => {
    const manager = new BrowserManager();
    Object.assign(manager as any, { client: {}, currentTargetId: 'target', currentTabId: 'tab', currentProfileContext: { id: 'profile' } });
    expect(manager.isAgentScopeCurrent({ profileId: 'profile', tabId: 'tab' })).toBe(true);
    (manager as any).currentTargetId = undefined;
    expect(manager.isAgentScopeCurrent({ profileId: 'profile', tabId: 'tab' })).toBe(false);
  });
});

const { listMock, connectMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
  connectMock: vi.fn(),
}));

vi.mock('chrome-remote-interface', () => {
  const CDP = (...args: unknown[]) =>
    (connectMock as unknown as (...a: unknown[]) => unknown)(...args);
  (CDP as unknown as { List: unknown }).List = listMock;
  return { default: CDP };
});

type FakeClient = {
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  CSS?: Record<string, ReturnType<typeof vi.fn>>;
  Runtime: { evaluate: ReturnType<typeof vi.fn>; [key: string]: ReturnType<typeof vi.fn> };
  DOM: Record<string, ReturnType<typeof vi.fn>>;
  Accessibility: Record<string, ReturnType<typeof vi.fn>>;
  Page: Record<string, ReturnType<typeof vi.fn>>;
  Network: Record<string, ReturnType<typeof vi.fn>>;
  Target: Record<string, ReturnType<typeof vi.fn>>;
  close: ReturnType<typeof vi.fn>;
};

function makeClient(overrides: Partial<FakeClient> = {}): FakeClient {
  return {
    on: vi.fn(),
    off: vi.fn(),
    Runtime: {
      evaluate: vi.fn(async () => ({ result: { value: 'pong' } })),
    },
    Page: {},
    DOM: {},
    Accessibility: {},
    Network: {
      enable: vi.fn(async () => undefined),
      requestWillBeSent: vi.fn(),
      loadingFinished: vi.fn(),
      loadingFailed: vi.fn(),
    },
    Target: {
      enable: vi.fn(async () => undefined),
      targetDestroyed: vi.fn(),
    },
    close: vi.fn(async () => undefined),
    ...overrides,
  } as FakeClient;
}

function captureWorld(client: FakeClient): void {
 client.CSS??={enable:vi.fn(async()=>undefined)};client.DOM.enable??=vi.fn(async()=>undefined);
 const evaluate=client.Runtime.evaluate.getMockImplementation() as (request: { expression: string }) => Promise<unknown>;
 client.Runtime.evaluate.mockImplementation(async request=>{
  if(request.expression.includes('.beginCapture('))return {result:{value:0}};
  if(request.expression.includes('.restoreCapture('))return {result:{value:true}};
  return evaluate(request);
 });
 client.Page.enable??=vi.fn(async()=>undefined);
 client.Page.getFrameTree=vi.fn(async()=>({frameTree:{frame:{id:'capture-frame',loaderId:'capture-document',url:'https://tab2.test'}}}));
 client.Page.createIsolatedWorld=vi.fn(async()=>({executionContextId:71}));
}

const pageTarget = { id: 'target-1', type: 'page', url: 'https://tab1.com', webSocketDebuggerUrl: 'ws://localhost:9222/devtools/page/1' };
const pageTarget2 = { id: 'target-2', type: 'page', url: 'https://tab2.com', webSocketDebuggerUrl: 'ws://localhost:9222/devtools/page/2' };

function fakePngBase64(width: number, height: number, bytes = 32): string {
  const png = Buffer.alloc(Math.max(bytes, 33));
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.writeUInt32BE(13,8);png.write('IHDR',12);png[24]=8;png[25]=6;
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  png.writeUInt32BE(crc32(png.subarray(12,29)),29);
  return png.toString('base64');
}

describe('BrowserManager', () => {
  beforeEach(() => {
    listMock.mockReset();
    connectMock.mockReset();
  });

  it('does not log raw CDP connection errors or host details', async () => {
    const marker = 'SYNTHETIC_PRIVATE_CDP_ERROR_628';
    listMock.mockRejectedValue(new Error(`target URL contains ${marker}`));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const manager = new BrowserManager({ host: marker, maxConnectAttempts: 1 });
    try {
      expect(await manager.connect()).toBeUndefined();
      expect(warning).toHaveBeenCalledWith('[BrowserManager] Failed to connect to CDP.', { attempts: 1, errorName: 'Error' });
      expect(JSON.stringify(warning.mock.calls)).not.toContain(marker);
    } finally { warning.mockRestore(); }
  });

  it('preserves the debugger when an invalidated input fence interrupts its health check', async () => {
    const client = makeClient();
    client.Runtime.evaluate.mockRejectedValueOnce(new AgentInputInterruptedError());
    const manager = new BrowserManager();
    const provider = vi.fn();
    Object.assign(manager as any, { client, activeTabProvider: provider });

    expect(await manager.connect()).toBeUndefined();
    expect(manager.getClient()).toBe(client);
    expect(provider).not.toHaveBeenCalled();
    expect(client.close).not.toHaveBeenCalled();
    expect(await manager.connect()).toBe(client);
    expect(provider).not.toHaveBeenCalled();
  });

  it('does not report a missing connection while an action fence prevents its health check', async () => {
    const contents = {};
    const release = beginAgentInputFence(contents, () => false);
    const client = makeClient();
    client.Runtime.evaluate.mockRejectedValue(new AgentInputInterruptedError());
    const manager = new BrowserManager();
    Object.assign(manager as any, { client, debuggerAdapter: { getAttachedWebContents: () => contents } });
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await manager.evaluate('1')).toBeUndefined();
      expect(manager.getClient()).toBe(client);
      expect(warning).not.toHaveBeenCalled();
    } finally { release(); warning.mockRestore(); }
  });

  it('connect() returns a client when CDP lists a page target', async () => {
    const client = makeClient();
    listMock.mockResolvedValue([pageTarget]);
    connectMock.mockResolvedValue(client);

    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    const result = await manager.connect();

    expect(result).toBe(client);
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(connectMock).toHaveBeenCalledTimes(1);
    expect(client.on).toHaveBeenCalledWith('disconnect', expect.any(Function));
  });

  it('connect() returns undefined when CDP has no inspectable targets (retry exhausted)', async () => {
    listMock.mockResolvedValue([]);

    const manager = new BrowserManager({ maxConnectAttempts: 3, connectRetryDelayMs: 1 });
    const result = await manager.connect();

    expect(result).toBeUndefined();
    expect(listMock).toHaveBeenCalledTimes(3);
    expect(connectMock).not.toHaveBeenCalled();
  });

  it('evaluate(expression) returns the value when connected', async () => {
    const client = makeClient({
      Runtime: {
        evaluate: vi.fn(async () => ({ result: { value: 42 } })),
      } as FakeClient['Runtime'],
    });
    listMock.mockResolvedValue([pageTarget]);
    connectMock.mockResolvedValue(client);

    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    const value = await manager.evaluate('1 + 1');

    expect(value).toBe(42);
    expect(client.Runtime.evaluate).toHaveBeenCalledWith(
      expect.objectContaining({ expression: '1 + 1', returnByValue: true }),
    );
  });

  it('uses the isolated evaluator for agent expressions and rejects a detach/reattach to the same scope in flight', async () => {
    const client = makeClient();
    const frame = { id: 'frame', loaderId: 'document', url: 'https://tab1.com' };
    client.Page.enable = vi.fn(async () => {});
    client.Page.getFrameTree = vi.fn(async () => ({ frameTree: { frame } }));
    client.Page.createIsolatedWorld = vi.fn(async () => ({ executionContextId: 71 }));
    listMock.mockResolvedValue([pageTarget]); connectMock.mockResolvedValue(client);
    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    await manager.attachToTab('tab-1', { url: 'https://tab1.com' });
    client.Runtime.evaluate.mockImplementation(async ({ expression }: any) => {
      if (expression === 'reattach during agent query') {
        await manager.disconnect();
        await manager.attachToTab('tab-1', { url: 'https://tab1.com' });
      }
      return { result: { value: 'result' } };
    });
    expect(await manager.evaluateAgent('normal agent query')).toBe('result');
    expect(client.Runtime.evaluate).toHaveBeenCalledWith(expect.objectContaining({ expression: 'normal agent query', contextId: 71 }));
    expect(await manager.evaluateAgent('reattach during agent query')).toBeUndefined();
  });

  it.each(['valid', 'covered', 'replaced', 'semantics', 'exception', 'navigation', 'forged-reference', 'late-reset'])('validates an isolated backend AX target: %s', async mode => {
    const client = makeClient();
    const frame = { id: 'frame', loaderId: 'document', url: 'https://tab1.com' };
    client.Page.enable = vi.fn(async () => {});
    client.Page.getFrameTree = vi.fn(async () => ({ frameTree: { frame: { ...frame } } }));
    client.Page.createIsolatedWorld = vi.fn(async () => ({ executionContextId: 71 }));
    client.Accessibility.getPartialAXTree = vi.fn(async () => ({ nodes: [{ backendDOMNodeId: 7, ignored: false, role: { value: 'button' }, name: { value: mode === 'semantics' ? 'Changed' : 'Confirm' } }] }));
    client.DOM.resolveNode = vi.fn(async () => ({ object: { objectId: 'isolated-node' } }));
    client.Runtime.callFunctionOn = vi.fn(async () => {
      if (mode === 'navigation') frame.loaderId = 'new-document';
      return { result: { value: !['covered', 'replaced'].includes(mode) }, ...(mode === 'exception' ? { exceptionDetails: {} } : {}) };
    });
    client.Runtime.releaseObjectGroup = vi.fn(async () => {
      if (mode === 'late-reset') (client.on.mock.calls.find(call => call[0] === 'Runtime.executionContextsCleared') as any)[1]();
    });
    listMock.mockResolvedValue([pageTarget]); connectMock.mockResolvedValue(client);
    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    await manager.attachToTab('tab-1', { url: 'https://tab1.com' });
    const document = await manager.captureAgentDocument(client as never);
    expect(document).toBeDefined();
    const node = { nodeId: 'one', role: 'button', name: 'Confirm', backendDOMNodeId: 7, isActionable: true, bounds: { x: 0, y: 0, width: 100, height: 40 }, center: { x: 50, y: 20 } };
    expect(await manager.isAxTargetCurrent(client as never, node, mode === 'forged-reference' ? { ...document! } : document!)).toBe(mode === 'valid');
    if (mode === 'forged-reference') expect(client.Runtime.callFunctionOn).not.toHaveBeenCalled();
    else expect(client.Runtime.releaseObjectGroup).toHaveBeenCalledWith({ objectGroup: expect.stringMatching(/^oyvyo-ax-/) });
    if (mode === 'valid') {
      expect(client.DOM.resolveNode).toHaveBeenCalledWith({ backendNodeId: 7, executionContextId: 71, objectGroup: expect.any(String) });
      expect(client.Runtime.callFunctionOn).toHaveBeenCalledWith(expect.objectContaining({ objectId: 'isolated-node', returnByValue: true }));
    }
  });

  it('evaluate returns undefined when there is no connection', async () => {
    listMock.mockResolvedValue([]);
    connectMock.mockResolvedValue(undefined);

    const manager = new BrowserManager({ maxConnectAttempts: 1, connectRetryDelayMs: 1 });
    const value = await manager.evaluate('1 + 1');

    expect(value).toBeUndefined();
  });

  it('attachToTab dynamically switches CDP target to the requested tab', async () => {
    const client1 = makeClient();
    const client2 = makeClient();
    listMock.mockResolvedValue([pageTarget, pageTarget2]);

    connectMock.mockResolvedValueOnce(client1);
    const manager = new BrowserManager({ maxConnectAttempts: 1 });

    const c1 = await manager.attachToTab('tab-1', { url: 'https://tab1.com' });
    expect(c1).toBe(client1);
    expect(manager.getCurrentTabId()).toBe('tab-1');

    connectMock.mockResolvedValueOnce(client2);
    const c2 = await manager.attachToTab('tab-2', { url: 'https://tab2.com' });
    expect(c2).toBe(client2);
    expect(manager.getCurrentTabId()).toBe('tab-2');
    expect(client1.close).toHaveBeenCalledTimes(1);
  });

  it('does not fall back to the Electron UI or DevTools target', async () => {
    listMock.mockResolvedValue([
      { id: 'ui', type: 'page', url: 'file:///app/dist/ui/index.html', webSocketDebuggerUrl: 'ws://ui' },
      { id: 'devtools', type: 'page', url: 'devtools://devtools/bundled/inspector.html', webSocketDebuggerUrl: 'ws://devtools' },
    ]);
    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    await expect(manager.attachToTab('tab-google', { url: 'https://www.google.com' })).resolves.toBeUndefined();
    expect(connectMock).not.toHaveBeenCalled();
  });

  it('keeps the current client while a navigation target is still settling', async () => {
    const client1 = makeClient();
    const client2 = makeClient();
    listMock
      .mockResolvedValueOnce([pageTarget])
      .mockResolvedValueOnce([pageTarget])
      .mockResolvedValue([pageTarget2]);
    connectMock.mockResolvedValueOnce(client1).mockResolvedValueOnce(client2);

    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    await manager.attachToTab('tab-1', { url: pageTarget.url });
    const switched = await manager.attachToTab('tab-2', { url: pageTarget2.url });

    expect(switched).toBe(client2);
    expect(client1.close).toHaveBeenCalledTimes(1);
  });

  it('waitForNetworkIdle returns true when requests are idle', async () => {
    const client = makeClient();
    listMock.mockResolvedValue([pageTarget]);
    connectMock.mockResolvedValue(client);

    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    await manager.connect();

    const isIdle = await manager.waitForNetworkIdle({ idleTimeMs: 10, timeoutMs: 100 });
    expect(isIdle).toBe(true);
  });

  it('waitForDomMutations evaluates observer only in its private document', async () => {
    const client = makeClient({
      Runtime: {
        evaluate: vi.fn(async () => ({ result: { value: true } })),
      } as FakeClient['Runtime'],
    });
    listMock.mockResolvedValue([pageTarget]);
    connectMock.mockResolvedValue(client);

    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    await manager.connect();

    captureWorld(client);
    const settled = await manager.waitForDomMutations({ silenceMs: 10, timeoutMs: 100 });
    expect(settled).toBe(true);
    expect(client.Runtime.evaluate).toHaveBeenCalledWith(
      expect.objectContaining({ awaitPromise: true, returnByValue: true }),
    );
  });



  it.each(['tab','profile','target','revision','document'])('discards an in-flight frame after %s scope changes', async changed => {
    const client=makeClient();captureWorld(client);listMock.mockResolvedValue([pageTarget2]);connectMock.mockResolvedValue(client);
    const manager=new BrowserManager({maxConnectAttempts:1});await manager.attachToTab('tab-2',{url:pageTarget2.url});
    let release!:(value:string)=>void;
    manager.setScreenshotProvider(()=>new Promise<string>(resolve=>{release=resolve;}));
    const pending=manager.captureScreenshot('tab-2');await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
    if(changed==='tab')(manager as any).currentTabId='different-tab';
    if(changed==='profile')(manager as any).currentProfileContext={id:'different-profile'};
    if(changed==='target')(manager as any).currentTargetId='different-target';
    if(changed==='revision')(manager as any).agentScopeRevision++;
    if(changed==='document')client.Page.getFrameTree.mockResolvedValue({frameTree:{frame:{id:'capture-frame',loaderId:'new-document',url:'https://tab2.test'}}});
    release(fakePngBase64(320,200));expect(await pending).toBeUndefined();
    expect(client.Runtime.evaluate.mock.calls.some(([request]:any[])=>request.expression.includes('.restoreCapture('))).toBe(!['tab','target','document'].includes(changed));
  });

  it.each(['frame-tree','isolated-world'])('does not capture through a page-world fallback without %s',async unavailable=>{
    const client=makeClient();captureWorld(client);listMock.mockResolvedValue([pageTarget2]);connectMock.mockResolvedValue(client);
    const manager=new BrowserManager({maxConnectAttempts:1});await manager.attachToTab('tab-2',{url:pageTarget2.url});
    if(unavailable==='frame-tree')client.Page.getFrameTree=undefined as any;
    else client.Page.createIsolatedWorld.mockResolvedValue({executionContextId:0});
    const provider=vi.fn(async()=>fakePngBase64(320,200));manager.setScreenshotProvider(provider);
    expect(await manager.captureScreenshot('tab-2')).toBeUndefined();expect(provider).not.toHaveBeenCalled();
    expect(client.Runtime.evaluate.mock.calls.filter(([r]:any[])=>r.expression.includes('.beginCapture('))).toHaveLength(0);
  });

  it('reports unavailable and failed screenshot attempts without changing their results', async () => {
    const metrics: Array<Record<string, unknown>> = [];
    const manager = new BrowserManager({ onScreenshotMetrics: metric => metrics.push(metric) });
    const run = vi.spyOn((manager as any).screenshotCapture, 'run');
    run.mockResolvedValueOnce(undefined);
    await expect(manager.captureScreenshot('tab')).resolves.toBeUndefined();
    run.mockRejectedValueOnce(new Error('fixture failure'));
    await expect(manager.captureScreenshot('tab')).rejects.toThrow('fixture failure');
    expect(metrics).toEqual([
      expect.objectContaining({ outcome: 'unavailable', bytes: 0 }),
      expect.objectContaining({ outcome: 'failed', bytes: 0 }),
    ]);
  });

  it.each([false, true])('never starts capture with an already aborted signal, metrics enabled: %s', async metricsEnabled => {
    const metrics: Array<Record<string, unknown>> = [];
    const manager = new BrowserManager(metricsEnabled ? { onScreenshotMetrics: metric => metrics.push(metric) } : {});
    const capture = vi.spyOn(manager as any, 'captureScreenshotCurrent');
    const controller = new AbortController();
    controller.abort();
    await expect(manager.captureScreenshot('tab', { signal: controller.signal })).resolves.toBeUndefined();
    expect(capture).not.toHaveBeenCalled();
    expect((manager as any).screenshotCapture.isPending).toBe(false);
    if (metricsEnabled) expect(metrics).toEqual([expect.objectContaining({ outcome: 'unavailable', bytes: 0 })]);
  });

  it('does not start native capture if cancelled before the queued microtask', async () => {
    const manager = new BrowserManager();
    const capture = vi.spyOn(manager as any, 'captureScreenshotCurrent');
    const controller = new AbortController();
    const result = manager.captureScreenshot('tab', { signal: controller.signal });
    controller.abort();
    await expect(result).resolves.toBeUndefined();
    await (manager as any).screenshotCapture.whenIdle();
    expect(capture).not.toHaveBeenCalled();
    expect((manager as any).screenshotCapture.isPending).toBe(false);
  });

  it('reports screenshot size without retaining image data or affecting capture', async () => {
    const client = makeClient();
    captureWorld(client);
    listMock.mockResolvedValue([pageTarget2]);
    connectMock.mockResolvedValue(client);
    const metrics: Array<Record<string, unknown>> = [];
    const manager = new BrowserManager({
      maxConnectAttempts: 1,
      onScreenshotMetrics: metric => {
        metrics.push(metric);
        throw new Error('observer failure');
      },
    });
    const frame = fakePngBase64(320, 200);
    manager.setScreenshotProvider(async () => frame);
    await manager.attachToTab('tab-2', { url: pageTarget2.url });
    await expect(manager.captureScreenshot('tab-2')).resolves.toBe(frame);
    expect(metrics).toHaveLength(1);
    expect(metrics[0]).toMatchObject({ outcome: 'captured', bytes: Buffer.byteLength(frame, 'base64') });
    expect(metrics[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(metrics)).not.toContain(frame);
    expect(Object.keys(metrics[0]).sort()).toEqual(['bytes', 'durationMs', 'outcome']);
  });

  it('captures screenshots for the explicitly requested task tab', async () => {
    const client = makeClient();
    captureWorld(client);
    listMock.mockResolvedValue([pageTarget2]);
    connectMock.mockResolvedValue(client);
    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    const frame = fakePngBase64(320, 200);
    const provider = vi.fn(async () => frame);
    manager.setScreenshotProvider(provider);
    await manager.attachToTab('tab-2', { url: pageTarget2.url });

    const limits = { maxBytes: 64, maxWidth: 320, maxHeight: 200 };
    await expect(manager.captureScreenshot('tab-2', limits)).resolves.toBe(frame);
    expect(provider).toHaveBeenCalledWith('tab-2', expect.objectContaining({ ...limits, signal: expect.any(AbortSignal) }));
    const overlayCalls = client.Runtime.evaluate.mock.calls.map(([request]: any[]) => request.expression);
    const hideCall = overlayCalls.find((expression) => expression.includes('.beginCapture('));
    const restoreCall = overlayCalls.find((expression) => expression.includes('.restoreCapture('));
    expect(hideCall).not.toContain('querySelectorAll');
    expect(client.Runtime.evaluate.mock.calls.filter(([request]:any[])=>request.expression.includes('.beginCapture(')||request.expression.includes('.restoreCapture(')).every(([request]:any[])=>request.contextId===71)).toBe(true);
    expect(restoreCall).toContain('visibility');
  });

  it('rejects a provider screenshot that violates limits without an unbounded CDP fallback', async () => {
    const client = makeClient({
      Page: { captureScreenshot: vi.fn(async () => ({ data: fakePngBase64(640, 480) })) } as any,
    });
    captureWorld(client);
    listMock.mockResolvedValue([pageTarget2]);
    connectMock.mockResolvedValue(client);
    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    manager.setScreenshotProvider(vi.fn(async () => fakePngBase64(640, 480)));
    await manager.attachToTab('tab-2', { url: pageTarget2.url });

    await expect(manager.captureScreenshot('tab-2', {
      maxBytes: 64,
      maxWidth: 320,
      maxHeight: 240,
    })).resolves.toBeUndefined();
    expect(client.Page.captureScreenshot).not.toHaveBeenCalled();
  });

  it('scales bounded CDP fallback screenshots to the requested viewport dimensions', async () => {
    const frame = fakePngBase64(500, 400);
    const client = makeClient({
      Runtime: {
        evaluate: vi.fn(async ({ expression }: { expression: string }) => expression.includes('window.innerWidth')
          ? { result: { value: { width: 1000, height: 800 } } }
          : { result: { value: 'pong' } }),
      } as any,
      Page: {
        enable: vi.fn(async () => undefined),
        captureScreenshot: vi.fn(async () => ({ data: frame })),
      } as any,
    });
    captureWorld(client);
    listMock.mockResolvedValue([pageTarget]);
    connectMock.mockResolvedValue(client);
    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    await manager.attachToTab('tab-1', { url: pageTarget.url });

    await expect(manager.captureScreenshot('tab-1', {
      maxBytes: 64,
      maxWidth: 500,
      maxHeight: 400,
    })).resolves.toBe(frame);
    expect(client.Page.captureScreenshot).toHaveBeenCalledWith({
      format: 'png',
      captureBeyondViewport: false,
      clip: { x: 0, y: 0, width: 1000, height: 800, scale: 0.5 },
    });
  });


  it.each(['valid', 'forged', 'scope-changed', 'document-changed'])('fences read-only document leases: %s', async mode => {
    const client = makeClient(); const frame = { id: 'frame', loaderId: 'document', url: 'https://tab1.com' };
    client.Page.enable = vi.fn(async () => {}); client.Page.getFrameTree = vi.fn(async () => ({ frameTree: { frame: { ...frame } } }));
    client.Page.createIsolatedWorld = vi.fn(async () => ({ executionContextId: 71 }));
    listMock.mockResolvedValue([pageTarget]); connectMock.mockResolvedValue(client);
    const manager = new BrowserManager({ maxConnectAttempts: 1 }); await manager.attachToTab('tab-1', { url: 'https://tab1.com' });
    const document = await manager.captureAgentDocument(client as never); expect(document).toBeDefined();
    if (mode === 'scope-changed') (manager as any).agentScopeRevision++;
    if (mode === 'document-changed') frame.loaderId = 'different-document';
    expect(await manager.isAgentDocumentCurrent(client as never, mode === 'forged' ? { ...document! } : document!)).toBe(mode === 'valid');
  });

  it.each(['valid', 'forged', 'scope-changed', 'document-changed', 'client-mismatch', 'late-scope', 'exception', 'transport', 'post-navigation'])('evaluates a mutation only in its admitted private document: %s', async mode => {
    const client = makeClient(), other = makeClient(); const frame = { id: 'frame', loaderId: 'document', url: 'https://tab1.com' };
    client.Page.enable = vi.fn(async () => {});
    client.Page.getFrameTree = vi.fn(async () => ({ frameTree: { frame: { ...frame } } }));
    client.Page.createIsolatedWorld = vi.fn(async () => ({ executionContextId: 71 }));
    listMock.mockResolvedValue([pageTarget]); connectMock.mockResolvedValue(client);
    const manager = new BrowserManager({ maxConnectAttempts: 1 }); await manager.attachToTab('tab-1', { url: 'https://tab1.com' });
    const document = await manager.captureAgentDocument(client as never); expect(document).toBeDefined();
    client.Runtime.evaluate.mockClear();
    if (mode === 'scope-changed') (manager as any).agentScopeRevision++;
    if (mode === 'document-changed') frame.loaderId = 'new-document';
    if (mode === 'late-scope') client.Page.createIsolatedWorld.mockImplementation(async () => { (manager as any).agentScopeRevision++; return { executionContextId: 71 }; });
    if (mode === 'exception') client.Runtime.evaluate.mockResolvedValue({ result: { value: true }, exceptionDetails: {} });
    else if (mode === 'transport') client.Runtime.evaluate.mockRejectedValue(new Error('Context destroyed PRIVATE_SELECT_CANARY'));
    else client.Runtime.evaluate.mockImplementation(async () => { if (mode === 'post-navigation') frame.loaderId = 'new-document'; return { result: { value: true } }; });
    const result = await manager.evaluateInAgentDocument(mode === 'client-mismatch' ? other as never : client as never, mode === 'forged' ? { ...document! } : document!, 'trusted mutation');
    expect(result).toBe(mode === 'valid' ? true : undefined);
    const dispatched = ['valid', 'exception', 'transport', 'post-navigation'].includes(mode);
    expect(client.Runtime.evaluate).toHaveBeenCalledTimes(dispatched ? 1 : 0);
    expect(other.Runtime.evaluate).not.toHaveBeenCalled();
    if (dispatched) expect(client.Runtime.evaluate).toHaveBeenCalledWith({ expression: 'trusted mutation', contextId: 71, awaitPromise: true, returnByValue: true });
  });

});


describe('bounded stabilization lifecycle', () => {
  it('retires owned renderer waits before closing the original transport and fences new admission', async () => {
    const manager=new BrowserManager(),client=makeClient();captureWorld(client);(manager as any).client=client;
    const calls:string[]=[];let release!:(value:boolean)=>void;
    const retire=vi.fn(()=>{calls.push('retire');return new Promise<boolean>(resolve=>{release=resolve;});});
    (manager as any).rendererWaitRetirements.add(retire);
    client.close.mockImplementation(async()=>{calls.push('close');});
    const closing=manager.disconnect();await vi.waitFor(()=>expect(retire).toHaveBeenCalledOnce());
    const connection=vi.spyOn(manager,'ensureConnection');expect(await manager.waitForDomMutations({timeoutMs:100})).toBe(false);expect(await manager.waitForLayoutStability(100)).toBe(false);expect(await manager.captureScreenshot()).toBeUndefined();expect(connection).not.toHaveBeenCalled();expect(client.close).not.toHaveBeenCalled();
    release(true);await closing;expect(calls).toEqual(['retire','close']);expect((manager as any).rendererWaitTransitionRevision).toBeUndefined();
  });
  it('retires profile-detoured waits and only clears the matching admission fence', async () => {
    const manager=new BrowserManager();let release!:(value:boolean)=>void;
    const retire=vi.fn(()=>new Promise<boolean>(resolve=>{release=resolve;}));(manager as any).rendererWaitRetirements.add(retire);
    manager.setProfileContext({id:'new-profile'}as never);await vi.waitFor(()=>expect(retire).toHaveBeenCalledOnce());
    const connection=vi.spyOn(manager,'ensureConnection');expect(await manager.waitForDomMutations({timeoutMs:100})).toBe(false);expect(connection).not.toHaveBeenCalled();
    (manager as any).rendererWaitTransitionRevision=999;release(true);await Promise.resolve();await Promise.resolve();expect((manager as any).rendererWaitTransitionRevision).toBe(999);
  });

  it.each([{silenceMs:0},{silenceMs:1.5},{timeoutMs:0},{timeoutMs:Infinity}])('refuses invalid DOM stability limits before connection: %j', async options => {
    const manager=new BrowserManager(),connection=vi.spyOn(manager,'ensureConnection');
    expect(await manager.waitForDomMutations(options)).toBe(false);expect(connection).not.toHaveBeenCalled();
  });
  it('does not connect for an already cancelled DOM observer', async () => {
    const manager=new BrowserManager(),connection=vi.spyOn(manager,'ensureConnection'),controller=new AbortController();controller.abort();
    expect(await manager.waitForDomMutations({signal:controller.signal})).toBe(false);expect(connection).not.toHaveBeenCalled();
  });
  it('does not fall back to the page world when DOM observer context acquisition fails', async () => {
    const manager=new BrowserManager(),client=makeClient();(manager as any).client=client;
    vi.spyOn(manager,'ensureConnection').mockResolvedValue(client as never);
    expect(await manager.waitForDomMutations({timeoutMs:100})).toBe(false);expect(client.Runtime.evaluate).not.toHaveBeenCalled();
  });
  it('rejects a late layout result even before the composite deadline timer can run', async () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const manager = new BrowserManager();
      vi.spyOn(manager, 'waitForNetworkIdle').mockResolvedValue(true);
      vi.spyOn(manager, 'waitForDomMutations').mockResolvedValue(true);
      vi.spyOn(manager, 'waitForLayoutStability').mockImplementation(async () => { now = 30; return true; });
      expect(await manager.waitForStability({ timeoutMs: 30 })).toBe(false);
    } finally { clock.mockRestore(); }
  });

  it.each(['pre-aborted', 'network-dom', 'layout'])('cancels stabilization at %s without admitting a later phase', async stage => {
    vi.useFakeTimers();
    try {
      const manager = new BrowserManager(), controller = new AbortController();
      let finishNetwork!: (value: boolean) => void, finishDom!: (value: boolean) => void, finishLayout!: (value: boolean) => void;
      const network = vi.spyOn(manager, 'waitForNetworkIdle').mockImplementation(() => new Promise(resolve => { finishNetwork = resolve; }));
      const dom = vi.spyOn(manager, 'waitForDomMutations').mockImplementation(() => new Promise(resolve => { finishDom = resolve; }));
      const layout = vi.spyOn(manager, 'waitForLayoutStability').mockImplementation(() => new Promise(resolve => { finishLayout = resolve; }));
      if (stage === 'pre-aborted') controller.abort();
      let result: boolean | undefined;
      const waiting = manager.waitForStability({ timeoutMs: 20, signal: controller.signal }).then(value => { result = value; });
      if (stage === 'layout') {
        finishNetwork(true); finishDom(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(layout).toHaveBeenCalledOnce();
      }
      controller.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(result).toBe(false);
      if (stage === 'pre-aborted') { expect(network).not.toHaveBeenCalled(); expect(dom).not.toHaveBeenCalled(); }
      else {
        finishNetwork(true); finishDom(true);
        if (stage === 'layout') finishLayout(true);
      }
      await vi.advanceTimersByTimeAsync(21); await waiting;
      expect(layout).toHaveBeenCalledTimes(stage === 'layout' ? 1 : 0);
    } finally { vi.useRealTimers(); }
  });

  it.each([0,-1,1.5,Infinity,NaN,30001])('rejects invalid layout budget %s before connection', async timeoutMs => {
    const manager = new BrowserManager();
    const connection = vi.spyOn(manager, 'ensureConnection');
    expect(await manager.waitForLayoutStability(timeoutMs)).toBe(false);
    expect(connection).not.toHaveBeenCalled();
  });
  it('does not fall back to the page world if an isolated layout sample is unavailable', async () => {
    const manager = new BrowserManager(), client = makeClient();
    vi.spyOn(manager, 'ensureConnection').mockResolvedValue(client as never);
    expect(await manager.waitForLayoutStability(100)).toBe(false);
    expect(client.Runtime.evaluate).not.toHaveBeenCalled();
  });
  it.each(['deadline', 'detached'])('does not start another CDP phase after the waiter is %s', async cause => {
    vi.useFakeTimers();
    try {
      const manager = new BrowserManager();
      let resolveNetwork!: (result: boolean) => void, resolveDom!: (result: boolean) => void;
      vi.spyOn(manager, 'waitForNetworkIdle').mockReturnValue(new Promise(resolve => { resolveNetwork = resolve; }));
      vi.spyOn(manager, 'waitForDomMutations').mockReturnValue(new Promise(resolve => { resolveDom = resolve; }));
      const layout = vi.spyOn(manager, 'waitForLayoutStability').mockResolvedValue(true);
      const waiting = manager.waitForStability({ timeoutMs: 20 });
      if (cause === 'deadline') await vi.advanceTimersByTimeAsync(21);
      else await manager.disconnect();
      resolveNetwork(true); resolveDom(true);
      expect(await waiting).toBe(false);
      await Promise.resolve();
      expect(layout).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it('reports partial stabilization as incomplete instead of accepting any finished await', async () => {
    const manager = new BrowserManager();
    vi.spyOn(manager, 'waitForNetworkIdle').mockResolvedValue(false);
    vi.spyOn(manager, 'waitForDomMutations').mockResolvedValue(true);
    vi.spyOn(manager, 'waitForLayoutStability').mockResolvedValue(true);
    expect(await manager.waitForStability()).toBe(false);
  });
});

describe('document lease profile revisions', () => {
  beforeEach(() => { listMock.mockReset(); connectMock.mockReset(); });
  it.each(['transient-detour','same-context'])('handles %s without confusing client equality with profile lineage', async mode => {
    const client = makeClient();
    const frame = { id: 'frame', loaderId: 'document', url: 'https://tab1.com' };
    client.Page.enable = vi.fn(async () => {});
    client.Page.getFrameTree = vi.fn(async () => ({ frameTree: { frame } }));
    client.Page.createIsolatedWorld = vi.fn(async () => ({ executionContextId: 71 }));
    listMock.mockResolvedValue([pageTarget]); connectMock.mockResolvedValue(client);
    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    await manager.attachToTab('tab-1', { url: 'https://tab1.com' });
    const original = { id: 'original-profile', partition: 'persist:original-profile', status: 'active' as const, isDefault: false, name: 'Original' };
    manager.setProfileContext(original);
    const document = await manager.captureAgentDocument(client as never); expect(document).toBeDefined();
    if (mode === 'transient-detour') manager.setProfileContext({ id: 'other', partition: 'persist:other', status: 'active', isDefault: false, name: 'Other' });
    manager.setProfileContext(original);
    expect(manager.getClient()).toBe(client);
    expect(await manager.isAgentDocumentCurrent(client as never, document!)).toBe(mode === 'same-context');
    const fresh = await manager.captureAgentDocument(client as never); expect(fresh).toBeDefined();
    expect(await manager.isAgentDocumentCurrent(client as never, fresh!)).toBe(true);
  });
});


describe('presentation retirement before transport teardown', () => {
  beforeEach(() => { listMock.mockReset(); connectMock.mockReset(); });
  async function attached() {
    const client=makeClient();captureWorld(client);listMock.mockResolvedValue([pageTarget2]);connectMock.mockResolvedValue(client);
    const manager=new BrowserManager({maxConnectAttempts:1});await manager.attachToTab('tab-2');client.Runtime.evaluate.mockClear();
    return {client,manager};
  }
  it('releases old presentation in the isolated document before closing its transport',async()=>{
    const {client,manager}=await attached();const calls:string[]=[];
    client.Runtime.evaluate.mockImplementation(async request=>{calls.push('evaluate');expect(request.contextId).toBe(71);expect(request.expression).toContain('.retireCapturesBefore(');return {result:{value:1}};});
    client.close.mockImplementation(async()=>{calls.push('close');});await manager.disconnect();
    expect(calls).toEqual(['evaluate','close']);expect(manager.getClient()).toBeUndefined();
  });
  it('bounds a stalled cleanup and never dispatches its late script after detach',async()=>{
    vi.useFakeTimers();try {
      const {client,manager}=await attached();let release!:()=>void;
      client.Page.enable=vi.fn(()=>new Promise<void>(resolve=>{release=resolve;}));
      const disconnect=manager.disconnect();await vi.advanceTimersByTimeAsync(249);expect(client.close).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);await disconnect;expect(client.close).toHaveBeenCalledOnce();
      release();await vi.advanceTimersByTimeAsync(0);expect(client.Runtime.evaluate).not.toHaveBeenCalled();
    }finally{vi.useRealTimers();}
  });
  it('leaves a newer attachment alive when an older disconnect cleanup resolves late',async()=>{
    const {client,manager}=await attached();let release!:()=>void;
    client.Page.enable=vi.fn(()=>new Promise<void>(resolve=>{release=resolve;}));const disconnect=manager.disconnect();
    const newer=makeClient();listMock.mockResolvedValue([pageTarget]);connectMock.mockResolvedValue(newer);
    expect(await manager.attachToTab('newer-tab')).toBe(newer);release();await disconnect;
    expect(manager.getClient()).toBe(newer);expect(manager.getCurrentTabId()).toBe('newer-tab');expect(newer.close).not.toHaveBeenCalled();
    expect(client.Runtime.evaluate).not.toHaveBeenCalled();
  });
  it.each(['transport','exception'])('continues teardown on %s without page-world fallback',async mode=>{
    const {client,manager}=await attached();
    if(mode==='transport')client.Runtime.evaluate.mockRejectedValue(new Error('Transport gone'));
    else client.Runtime.evaluate.mockResolvedValue({result:{value:false},exceptionDetails:{}});
    await manager.disconnect();expect(client.close).toHaveBeenCalledOnce();expect(client.Runtime.evaluate).toHaveBeenCalledTimes(1);
    expect(client.Runtime.evaluate.mock.calls[0][0].contextId).toBe(71);
  });
});


describe('CSS mutation capture retirement',()=>{
 const events=['CSS.styleSheetChanged','CSS.styleSheetAdded','CSS.styleSheetRemoved','CSS.mediaQueryResultChanged','CSS.fontsUpdated'];
 async function setupCapture(){const client=makeClient();captureWorld(client);listMock.mockResolvedValue([pageTarget2]);connectMock.mockResolvedValue(client);const manager=new BrowserManager({maxConnectAttempts:1});await manager.attachToTab('tab-2',{url:pageTarget2.url});return {client,manager};}
 it.each(['native-provider','cdp'].flatMap(transport=>events.map(event=>({transport,event}))))('handles $event during $transport capture without trusting restored CSS',async({transport,event})=>{
  const {client,manager}=await setupCapture();const frame=fakePngBase64(320,200);let release!:()=>void;
  if(transport==='native-provider')manager.setScreenshotProvider(()=>new Promise<string>(resolve=>{release=()=>resolve(frame);}));
  else client.Page.captureScreenshot=vi.fn(()=>new Promise(resolve=>{release=()=>resolve({data:frame});}));
  const pending=manager.captureScreenshot('tab-2');await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
  const listener=client.on.mock.calls.find(([name])=>name===event)?.[1];listener?.({});listener?.({});release();if(event==='CSS.mediaQueryResultChanged'){expect(await pending).toBe(frame);expect(listener).toBeUndefined();return;}expect(await pending).toBeUndefined();
  expect(client.off.mock.calls.some(([name,handler])=>name===event&&handler===listener)).toBe(true);
 });
 it.each(['missing','rejected'])('fails closed before capture when CSS monitoring is %s',async mode=>{
  const {client,manager}=await setupCapture();if(mode==='missing')client.CSS=undefined;else client.CSS!.enable.mockRejectedValue(new Error('CSS unavailable'));
  const provider=vi.fn(async()=>fakePngBase64(320,200));manager.setScreenshotProvider(provider);expect(await manager.captureScreenshot('tab-2')).toBeUndefined();expect(provider).not.toHaveBeenCalled();
 });
 it('logs only a safe error category when a screenshot provider fails',async()=>{
  const {manager}=await setupCapture(),warning=vi.spyOn(console,'warn').mockImplementation(()=>undefined);
  const secret='synthetic-private-token-7f3a';manager.setScreenshotProvider(async()=>{throw new Error(`capture failed for https://example.test/?token=${secret}`);});
  try{
   expect(await manager.captureScreenshot('tab-2')).toBeUndefined();
   expect(warning).toHaveBeenCalledWith('[BrowserManager] screenshotProvider falhou:','Error');
   expect(JSON.stringify(warning.mock.calls)).not.toContain(secret);
  }finally{warning.mockRestore();}
 });
 it('does not log page data returned in a CDP evaluation error',async()=>{
  const {client,manager}=await setupCapture(),errorLog=vi.spyOn(console,'error').mockImplementation(()=>undefined);
  const secret='synthetic-private-token-cdp-91bd';vi.spyOn(manager as any,'ensureConnection').mockResolvedValue(client);
  client.Runtime.evaluate.mockRejectedValueOnce(new Error(`Evaluation failed at https://example.test/?token=${secret}`));
  try{
   expect(await manager.evaluate('document.title')).toBeUndefined();
   expect(errorLog).toHaveBeenCalledWith('[BrowserManager] evaluate failed:','Error');
   expect(JSON.stringify(errorLog.mock.calls)).not.toContain(secret);
  }finally{errorLog.mockRestore();}
 });
 it('arms after initial stylesheet enumeration and preserves an unchanged public frame',async()=>{
  const {client,manager}=await setupCapture(),frame=fakePngBase64(320,200);client.CSS!.enable.mockImplementation(async()=>{for(const [name,handler]of client.on.mock.calls)if(name==='CSS.styleSheetAdded')handler({header:{styleSheetId:'initial'}});});manager.setScreenshotProvider(async()=>frame);
  expect(await manager.captureScreenshot('tab-2')).toBe(frame);expect(client.CSS!.enable).toHaveBeenCalledTimes(1);expect(client.off.mock.calls.filter(([name])=>events.includes(name))).toHaveLength(4);
 });
 it('removes listeners on cancellation while keeping replacement blocked until native settlement',async()=>{
  const {client,manager}=await setupCapture();const controller=new AbortController();let release!:(frame:string)=>void;const provider=vi.fn(()=>new Promise<string>(resolve=>{release=resolve;}));manager.setScreenshotProvider(provider);
  const pending=manager.captureScreenshot('tab-2',{signal:controller.signal});await vi.waitFor(()=>expect(release).toBeTypeOf('function'));controller.abort();expect(await pending).toBeUndefined();await vi.waitFor(()=>expect(client.off.mock.calls.filter(([name])=>events.includes(name))).toHaveLength(4));expect(await manager.captureScreenshot('tab-2')).toBeUndefined();expect(provider).toHaveBeenCalledTimes(1);release(fakePngBase64(320,200));await(manager as any).screenshotCapture.whenIdle();
 });
});

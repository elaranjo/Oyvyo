import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserManager } from '../core/browser_manager';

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
  Runtime: { evaluate: ReturnType<typeof vi.fn> };
  Page: Record<string, ReturnType<typeof vi.fn>>;
  Network: Record<string, ReturnType<typeof vi.fn>>;
  Target: Record<string, ReturnType<typeof vi.fn>>;
  close: ReturnType<typeof vi.fn>;
};

function makeClient(overrides: Partial<FakeClient> = {}): FakeClient {
  return {
    on: vi.fn(),
    Runtime: {
      evaluate: vi.fn(async () => ({ result: { value: 'pong' } })),
    },
    Page: {},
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

const pageTarget = { id: 'target-1', type: 'page', url: 'https://tab1.com', webSocketDebuggerUrl: 'ws://localhost:9222/devtools/page/1' };
const pageTarget2 = { id: 'target-2', type: 'page', url: 'https://tab2.com', webSocketDebuggerUrl: 'ws://localhost:9222/devtools/page/2' };

function fakePngBase64(width: number, height: number, bytes = 32): string {
  const png = Buffer.alloc(Math.max(bytes, 24));
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  return png.toString('base64');
}

describe('BrowserManager', () => {
  beforeEach(() => {
    listMock.mockReset();
    connectMock.mockReset();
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

  it('waitForDomMutations evaluates observer expression in page', async () => {
    const client = makeClient({
      Runtime: {
        evaluate: vi.fn(async () => ({ result: { value: true } })),
      } as FakeClient['Runtime'],
    });
    listMock.mockResolvedValue([pageTarget]);
    connectMock.mockResolvedValue(client);

    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    await manager.connect();

    const settled = await manager.waitForDomMutations({ silenceMs: 10, timeoutMs: 100 });
    expect(settled).toBe(true);
    expect(client.Runtime.evaluate).toHaveBeenCalledWith(
      expect.objectContaining({ awaitPromise: true, returnByValue: true }),
    );
  });

  it('captureFocusCrop delegates to focusCropProvider when configured', async () => {
    const manager = new BrowserManager();
    const provider = vi.fn(async () => 'base64cropdata');
    manager.setFocusCropProvider(provider);

    const result = await manager.captureFocusCrop({ x: 500, y: 300 }, 320);
    expect(provider).toHaveBeenCalledWith({ x: 500, y: 300 }, 320, undefined);
    expect(result).toBe('base64cropdata');
  });

  it('captures screenshots for the explicitly requested task tab', async () => {
    const client = makeClient();
    listMock.mockResolvedValue([pageTarget2]);
    connectMock.mockResolvedValue(client);
    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    const frame = fakePngBase64(320, 200);
    const provider = vi.fn(async () => frame);
    manager.setScreenshotProvider(provider);
    await manager.attachToTab('tab-2', { url: pageTarget2.url });

    const limits = { maxBytes: 64, maxWidth: 320, maxHeight: 200 };
    await expect(manager.captureScreenshot('tab-2', limits)).resolves.toBe(frame);
    expect(provider).toHaveBeenCalledWith('tab-2', limits);
    const overlayCalls = client.Runtime.evaluate.mock.calls.map(([request]: any[]) => request.expression);
    const hideCall = overlayCalls.find((expression) => expression.includes('#oyvyo-virtual-cursor'));
    const restoreCall = overlayCalls.find((expression) => expression.includes('removeProperty'));
    expect(hideCall).toContain('oyvyo-som-container');
    expect(restoreCall).toContain('visibility');
  });

  it('rejects a provider screenshot that violates limits without an unbounded CDP fallback', async () => {
    const client = makeClient({
      Page: { captureScreenshot: vi.fn(async () => ({ data: fakePngBase64(640, 480) })) } as any,
    });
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

  it('captureFocusCrop falls back to CDP clip screenshot when provider is absent', async () => {
    const client = makeClient({
      Page: {
        enable: vi.fn(async () => undefined) as any,
        captureScreenshot: vi.fn(async () => ({ data: 'cdp-cropped-png' })) as any,
      },
    });
    listMock.mockResolvedValue([pageTarget]);
    connectMock.mockResolvedValue(client);

    const manager = new BrowserManager({ maxConnectAttempts: 1 });
    await manager.connect();

    const result = await manager.captureFocusCrop({ x: 400, y: 200 }, 300);
    expect(client.Page.captureScreenshot).toHaveBeenCalledWith({
      format: 'png',
      clip: {
        x: 250, // 400 - 150
        y: 50,  // 200 - 150
        width: 300,
        height: 300,
        scale: 1,
      },
    });
    expect(result).toBe('cdp-cropped-png');
  });
});

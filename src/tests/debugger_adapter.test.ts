import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WebContentsDebuggerAdapter } from '../core/debugger_adapter';
import { BrowserManager } from '../core/browser_manager';

describe('WebContents Debugger Adapter & Ownership', () => {
  let mockWebContents: any;
  let mockDebugger: any;
  let adapter: WebContentsDebuggerAdapter;

  beforeEach(() => {
    mockDebugger = {
      isAttached: vi.fn(() => false),
      attach: vi.fn(() => {
        mockDebugger.isAttached.mockReturnValue(true);
      }),
      detach: vi.fn(() => {
        mockDebugger.isAttached.mockReturnValue(false);
      }),
      sendCommand: vi.fn(async (method: string, params?: any) => {
        if (method === 'Runtime.evaluate') {
          return { result: { value: 'evaluated-result' } };
        }
        if (method === 'Page.navigate') {
          return { frameId: 'frame-1' };
        }
        return { success: true };
      }),
      on: vi.fn(),
    };

    mockWebContents = {
      id: 101,
      isDestroyed: vi.fn(() => false),
      debugger: mockDebugger,
      once: vi.fn(),
    };

    adapter = new WebContentsDebuggerAdapter();
  });

  describe('Attachment and Target Ownership', () => {
    it('attaches directly to webContents.debugger for a managed tab', async () => {
      const ok = await adapter.attach(mockWebContents, 'tab-1');
      expect(ok).toBe(true);
      expect(mockDebugger.attach).toHaveBeenCalledWith('1.3');
      expect(adapter.isAttached()).toBe(true);
      expect(adapter.getAttachedTabId()).toBe('tab-1');
      expect(adapter.getAttachedWebContents()).toBe(mockWebContents);
    });

    it('serializes ownership across tab switches by detaching previous target', async () => {
      await adapter.attach(mockWebContents, 'tab-1');
      expect(adapter.getAttachedTabId()).toBe('tab-1');

      const secondDebugger = {
        isAttached: vi.fn(() => false),
        attach: vi.fn(() => {
          secondDebugger.isAttached.mockReturnValue(true);
        }),
        detach: vi.fn(),
        sendCommand: vi.fn(async () => ({})),
        on: vi.fn(),
      };
      const secondWebContents = {
        id: 102,
        isDestroyed: vi.fn(() => false),
        debugger: secondDebugger,
        once: vi.fn(),
      };

      await adapter.attach(secondWebContents as any, 'tab-2');
      expect(mockDebugger.detach).toHaveBeenCalled();
      expect(secondDebugger.attach).toHaveBeenCalled();
      expect(adapter.getAttachedTabId()).toBe('tab-2');
      expect(adapter.getAttachedWebContents()).toBe(secondWebContents);
    });

    it('rejects commands when unattached or target is destroyed (fail-closed)', async () => {
      expect(adapter.isAttached()).toBe(false);
      await expect(adapter.sendCommand('Runtime.evaluate')).rejects.toThrow(/No active or alive debugger/);

      await adapter.attach(mockWebContents, 'tab-1');
      mockWebContents.isDestroyed.mockReturnValue(true);

      await expect(adapter.sendCommand('Runtime.evaluate')).rejects.toThrow(/No active or alive debugger/);
    });

    it('handles attach conflict fail-closed without leaving stale session', async () => {
      mockDebugger.attach.mockImplementation(() => {
        throw new Error('Another debugger is already attached');
      });

      const ok = await adapter.attach(mockWebContents, 'tab-conflict');
      expect(ok).toBe(false);
      expect(adapter.isAttached()).toBe(false);
      expect(adapter.getAttachedTabId()).toBeUndefined();
    });
  });

  describe('CDP Domain Proxy Execution', () => {
    it('executes Runtime.evaluate and Page.navigate through adapter domain proxies', async () => {
      await adapter.attach(mockWebContents, 'tab-1');

      const evalRes = await adapter.Runtime.evaluate({ expression: '2 + 2', returnByValue: true });
      expect(mockDebugger.sendCommand).toHaveBeenCalledWith('Runtime.evaluate', {
        expression: '2 + 2',
        returnByValue: true,
      });
      expect(evalRes.result.value).toBe('evaluated-result');

      await adapter.Page.navigate({ url: 'https://example.com' });
      expect(mockDebugger.sendCommand).toHaveBeenCalledWith('Page.navigate', {
        url: 'https://example.com',
      });
    });
  });

  describe('BrowserManager Integration with Adapter', () => {
    it('refuses to attach the debugger to a protected authentication document', async () => {
      mockWebContents.getURL = vi.fn(() => 'https://accounts.google.com/v3/signin/identifier');
      const bm = new BrowserManager();

      const client = await bm.attachToTab('tab-auth', {
        url: mockWebContents.getURL(),
        webContents: mockWebContents,
      });

      expect(client).toBeUndefined();
      expect(mockDebugger.attach).not.toHaveBeenCalled();
      expect(bm.getCurrentTabId()).toBeUndefined();
    });

    it('disconnects an existing client when its document navigates to protected authentication', async () => {
      let currentUrl = 'https://example.com';
      mockWebContents.getURL = vi.fn(() => currentUrl);
      const bm = new BrowserManager();
      await bm.attachToWebContents(mockWebContents, 'tab-1');
      expect(mockDebugger.attach).toHaveBeenCalledTimes(1);

      mockDebugger.sendCommand.mockClear();
      mockDebugger.detach.mockClear();
      currentUrl = 'https://accounts.google.com/v3/signin/identifier';

      await expect(bm.connect()).resolves.toBeUndefined();
      expect(mockDebugger.detach).toHaveBeenCalledTimes(1);
      expect(mockDebugger.sendCommand).not.toHaveBeenCalled();
      expect(bm.getCurrentTabId()).toBeUndefined();
    });

    it('evaluates expressions via attached webContents in BrowserManager', async () => {
      const bm = new BrowserManager();
      const client = await bm.attachToWebContents(mockWebContents, 'tab-bm');
      expect(client).toBeDefined();

      const result = await bm.evaluate<string>('window.title');
      expect(result).toBe('evaluated-result');

      await bm.disconnect();
      expect(mockDebugger.detach).toHaveBeenCalled();
      expect(bm.getCurrentTabId()).toBeUndefined();
    });
  });
});

import { beginAgentInputFence } from '../core/agent_input_fence';
import { consumeAgentPointerInput, hasAgentPointerInput } from '../core/agent_pointer_input';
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
      sendCommand: vi.fn(async (method: string) => {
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

  it('forwards the CSS capture monitor through the owned native debugger', async()=>{await adapter.attach(mockWebContents,'tab-1');await adapter.CSS.enable();expect(mockDebugger.sendCommand).toHaveBeenCalledWith('CSS.enable',undefined);});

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

function physicalDebuggerTarget() {
  const debuggerTarget = new (require('events').EventEmitter)(); let attached = false;
  debuggerTarget.isAttached = () => attached;
  debuggerTarget.attach = () => { attached = true; };
  debuggerTarget.detach = () => { attached = false; debuggerTarget.emit('detach', {}, 'test detach'); };
  debuggerTarget.sendCommand = vi.fn(async () => ({}));
  const contents = new (require('events').EventEmitter)(); contents.debugger = debuggerTarget; contents.isDestroyed = () => false;
  return contents;
}
it('ignores destruction, detach and messages from an old view after retargeting', async () => {
  const adapter = new WebContentsDebuggerAdapter(), first = physicalDebuggerTarget(), second = physicalDebuggerTarget();
  await adapter.attach(first, 'first'); await adapter.attach(second, 'second');
  const disconnected = vi.fn(), message = vi.fn(); adapter.on('disconnect', disconnected); adapter.on('message', message);
  first.emit('destroyed'); first.debugger.emit('detach', {}, 'late old detach'); first.debugger.emit('message', {}, 'Runtime.consoleAPICalled', {});
  expect(adapter.isAttached()).toBe(true); expect(adapter.getAttachedTabId()).toBe('second'); expect(disconnected).not.toHaveBeenCalled(); expect(message).not.toHaveBeenCalled();
  expect(first.debugger.listenerCount('message')).toBe(0); expect(first.listenerCount('destroyed')).toBe(0);
  second.debugger.emit('message', {}, 'Runtime.consoleAPICalled', {}); expect(message).toHaveBeenCalledOnce();
  second.emit('destroyed'); expect(adapter.isAttached()).toBe(false); expect(disconnected).toHaveBeenCalledOnce();
});
it('rejects an old in-flight CDP result without clearing the newer session', async () => {
  const adapter = new WebContentsDebuggerAdapter(), first = physicalDebuggerTarget(), second = physicalDebuggerTarget();
  await adapter.attach(first, 'first'); let release!: (value: unknown) => void;
  first.debugger.sendCommand.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const old = adapter.sendCommand('Runtime.evaluate', { expression: 'old document' });
  await adapter.attach(second, 'second'); release({ result: { value: 'stale first view' } });
  await expect(old).rejects.toThrow('scope changed'); expect(adapter.isAttached()).toBe(true); expect(adapter.getAttachedTabId()).toBe('second');
});
it('lets the newest overlapping attach own the adapter and cleans its listeners on explicit detach', async () => {
  const adapter = new WebContentsDebuggerAdapter(), first = physicalDebuggerTarget(), second = physicalDebuggerTarget();
  const results = await Promise.all([adapter.attach(first, 'first'), adapter.attach(second, 'second')]);
  expect(results).toEqual([false, true]); expect(adapter.getAttachedTabId()).toBe('second');
  await adapter.detach(); expect(second.debugger.listenerCount('message')).toBe(0); expect(second.listenerCount('destroyed')).toBe(0);
});
it('does not let an older BrowserManager attach clear a newer owner', async () => {
  const manager = new BrowserManager(); const adapter = (manager as any).debuggerAdapter;
  let release!: (value: boolean) => void;
  vi.spyOn(adapter, 'attach').mockImplementation((_contents, tabId) => tabId === 'old' ? new Promise<boolean>(resolve => { release = resolve; }) : Promise.resolve(true));
  vi.spyOn(manager as any, 'immunizePageAgainstResizing').mockResolvedValue(undefined);
  const first = { id: 9001, getURL: () => 'https://example.test/old', isDestroyed: () => false };
  const second = { id: 9002, getURL: () => 'https://example.test/new', isDestroyed: () => false };
  const old = manager.attachToWebContents(first, 'old');
  await manager.attachToWebContents(second, 'new'); release(false); await old;
  expect(manager.getCurrentTabId()).toBe('new'); expect((manager as any).client).toBe(adapter);
});

it.each(['retarget', 'reattach', 'tab-alias-roundtrip', 'Page.frameNavigated', 'Page.frameDetached', 'Runtime.executionContextsCleared'])('invalidates a captured input transport on %s without dispatch to the next target', async change => {
  const adapter = new WebContentsDebuggerAdapter(), first = physicalDebuggerTarget(), second = physicalDebuggerTarget();
  await adapter.attach(first, 'first');
  const input = adapter.captureInputSession();
  await input.dispatchMouseEvent({ type: 'mouseMoved', x: 20, y: 20 });
  if (change === 'retarget') await adapter.attach(second, 'second');
  else if (change === 'tab-alias-roundtrip') { await adapter.attach(first, 'alias'); await adapter.attach(first, 'first'); }
  else if (change === 'reattach') { await adapter.detach(); await adapter.attach(first, 'first'); }
  else first.debugger.emit('message', {}, change, {});
  first.debugger.sendCommand.mockClear(); second.debugger.sendCommand.mockClear();
  await expect(input.dispatchMouseEvent({ type: 'mousePressed', x: 20, y: 20 })).rejects.toThrow('Input session changed before dispatch');
  expect(first.debugger.sendCommand).not.toHaveBeenCalled(); expect(second.debugger.sendCommand).not.toHaveBeenCalled();
  await adapter.captureInputSession().dispatchMouseEvent({ type: 'mouseMoved', x: 30, y: 30 });
  expect((change === 'retarget' ? second : first).debugger.sendCommand).toHaveBeenCalledOnce();
});

it('does not accept a late bound input result after retarget and never replays it', async () => {
  const adapter = new WebContentsDebuggerAdapter(), first = physicalDebuggerTarget(), second = physicalDebuggerTarget();
  await adapter.attach(first, 'first'); const input = adapter.captureInputSession();
  let release!: (value: unknown) => void;
  first.debugger.sendCommand.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const pending = input.insertText({ text: 'public' });
  await adapter.attach(second, 'second'); second.debugger.sendCommand.mockClear(); release({});
  await expect(pending).rejects.toThrow('Input session changed after dispatch');
  await expect(input.dispatchKeyEvent({ type: 'keyUp' })).rejects.toThrow('before dispatch');
  expect(second.debugger.sendCommand).not.toHaveBeenCalled();
});

it.each(['direct', 'captured'] as const)('retires one native pointer expectation after failed %s transport', async route => {
  const target = physicalDebuggerTarget(), adapter = new WebContentsDebuggerAdapter(); await adapter.attach(target, 'current');
  target.debugger.sendCommand.mockImplementationOnce(async () => {
    expect(hasAgentPointerInput(target)).toBe(true);
    const event = { type: 'mouseDown', x: 20, y: 30, button: 'left' };
    expect(consumeAgentPointerInput(target, event)).toBe(true); expect(consumeAgentPointerInput(target, event)).toBe(false);
    throw new Error('Controlled transport failure');
  });
  const input = route === 'captured' ? adapter.captureInputSession() : adapter.Input;
  await expect(input.dispatchMouseEvent({ type: 'mousePressed', x: 20, y: 30, button: 'left' })).rejects.toThrow('Controlled');
  expect(hasAgentPointerInput(target)).toBe(false); await adapter.close();
});
it.each(['direct', 'captured'] as const)('invalidates %s pointer expectation on a new document before accepting its reply', async route => {
  const target = physicalDebuggerTarget(), adapter = new WebContentsDebuggerAdapter(); await adapter.attach(target, 'current');
  target.debugger.sendCommand.mockImplementationOnce(async () => {
    expect(hasAgentPointerInput(target)).toBe(true); target.debugger.emit('message', {}, 'Page.frameNavigated', {});
    expect(consumeAgentPointerInput(target, { type: 'mouseDown', x: 20, y: 30, button: 'left' })).toBe(false); return {};
  });
  const input = route === 'captured' ? adapter.captureInputSession() : adapter.Input;
  await expect(input.dispatchMouseEvent({ type: 'mousePressed', x: 20, y: 30, button: 'left' })).rejects.toThrow(/scope changed|session changed/);
  expect(hasAgentPointerInput(target)).toBe(false); await adapter.close();
});

it('blocks stale/new/direct input after intervention and permits only one captured owned release', async () => {
  const target = physicalDebuggerTarget(), adapter = new WebContentsDebuggerAdapter(); await adapter.attach(target,'current');
  let current = true; const end = beginAgentInputFence(target,()=>current), input=adapter.captureInputSession();
  const press={type:'mousePressed',button:'left',x:20.25,y:30.75};
  await expect(adapter.Input.dispatchMouseEvent(press)).rejects.toThrow('interrupted');
  await input.dispatchMouseEvent(press); current=false;target.debugger.sendCommand.mockClear();
  await expect(input.insertText({text:'public'})).rejects.toThrow('interrupted');
  await expect(adapter.captureInputSession().dispatchMouseEvent(press)).rejects.toThrow('interrupted');
  await expect(adapter.Input.dispatchMouseEvent(press)).rejects.toThrow('interrupted');
  expect(target.debugger.sendCommand).not.toHaveBeenCalled();
  await input.dispatchMouseEvent({...press,type:'mouseReleased'});expect(target.debugger.sendCommand).toHaveBeenCalledOnce();
  await expect(input.dispatchMouseEvent({...press,type:'mouseReleased'})).rejects.toThrow('interrupted');
  end(); const next=beginAgentInputFence(target,()=>true);
  await expect(input.dispatchMouseEvent(press)).rejects.toThrow('interrupted');next();await adapter.close();
});

it.each(['Runtime.evaluate','Runtime.callFunctionOn','DOM.focus','Page.navigate','Page.navigateToHistoryEntry','Page.reload','Page.stopLoading','Accessibility.getFullAXTree'])(
  'does not dispatch %s through an invalid action, including preparatory reads', async method => {
    const target=physicalDebuggerTarget(),adapter=new WebContentsDebuggerAdapter();await adapter.attach(target,'current');
    let current=true;const end=beginAgentInputFence(target,()=>current);
    await adapter.sendCommand(method,{});target.debugger.sendCommand.mockClear();current=false;
    await expect(adapter.sendCommand(method,{})).rejects.toThrow('interrupted');
    const nested=beginAgentInputFence(target,()=>true);
    await expect(adapter.sendCommand(method,{})).rejects.toThrow('interrupted');
    expect(target.debugger.sendCommand).not.toHaveBeenCalled();nested();end();
    await expect(adapter.sendCommand(method,{})).resolves.toBeDefined();await adapter.close();
  });
it('allows remote handle cleanup during interruption without allowing page scripts', async()=>{
  const target=physicalDebuggerTarget(),adapter=new WebContentsDebuggerAdapter();await adapter.attach(target,'current');
  const end=beginAgentInputFence(target,()=>false);target.debugger.sendCommand.mockClear();
  await adapter.sendCommand('Runtime.releaseObjectGroup',{objectGroup:'owned'});
  await adapter.sendCommand('Runtime.releaseObject',{objectId:'owned'});
  expect(target.debugger.sendCommand).toHaveBeenCalledTimes(2);end();await adapter.close();
});

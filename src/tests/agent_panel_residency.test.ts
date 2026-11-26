import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { AgentPanelResidency } from '../main/agent_panel_residency';
import { EmbeddedModels } from '../ai/embedded_models';
import { windowContextRegistry } from '../profiles/window_context_registry';
import type { ProfileContext } from '../profiles/schemas';

function fixture(id: number, partition = `persist:profile-${id}`) {
  const contents = new EventEmitter() as any;
  contents.id = id; contents.mainFrame = { isDestroyed: () => false };
  contents.isDestroyed = () => false;
  const window = new EventEmitter() as any;
  window.id = id; window.webContents = contents; window.isDestroyed = () => false;
  const context = { id: `profile-${id}`, partition, status: 'active' } as ProfileContext;
  windowContextRegistry.bindWindow(window, context); windowContextRegistry.activateWindow(window);
  return { window, contents, context };
}

afterEach(() => { windowContextRegistry.clear(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('agent panel model residency', () => {
  it('keeps the real model manager open while another normal/private window remains, with one cooldown after the last close', async () => {
    vi.useFakeTimers();
    const a = fixture(8101), b = fixture(8102, 'private:test-panel');
    const unloadModel = vi.fn(async () => {});
    const model = new EmbeddedModels({ getSidecar: () => ({ unloadModel } as any) });
    const changes = vi.fn((open: boolean) => model.setChatOpen(open));
    const panels = new AgentPanelResidency(changes);
    panels.set(a.window, true); panels.set(b.window, true); panels.set(a.window, false);
    expect(changes.mock.calls).toEqual([[true]]); expect(model.isChatActive()).toBe(true);
    await model.unload(); expect(unloadModel).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000); expect(unloadModel).not.toHaveBeenCalled();
    panels.set(b.window, false); expect(changes.mock.calls).toEqual([[true], [false]]);
    expect(unloadModel).toHaveBeenCalledExactlyOnceWith('showui-2b');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(unloadModel.mock.calls).toEqual([['showui-2b'], ['qwen2.5-0.5b'], ['showui-2b']]);
    await model.unload(true);
  });

  it('deduplicates owner events and ignores subframe and same-document navigation', () => {
    const a = fixture(8103), changes = vi.fn(), panels = new AgentPanelResidency(changes);
    const before = a.contents.listenerCount('destroyed');
    panels.set(a.window, true); panels.set(a.window, true);
    expect(a.contents.listenerCount('destroyed')).toBe(before + 1);
    a.contents.emit('did-start-navigation', {}, 'public://fixture', false, false);
    a.contents.emit('did-start-navigation', {}, 'public://fixture#hash', true, true);
    expect(panels.anyOpen).toBe(true); expect(changes).toHaveBeenCalledTimes(1);
    a.contents.emit('did-start-navigation', {}, 'public://next', false, true);
    expect(panels.anyOpen).toBe(false); expect(a.contents.listenerCount('destroyed')).toBe(before);
    expect(a.window.listenerCount('closed')).toBe(0);
  });

  it('retires a crashed renderer without letting its old callback retire a reopened owner', () => {
    const a = fixture(8104), changes = vi.fn(), panels = new AgentPanelResidency(changes);
    panels.set(a.window, true);
    const oldRetire = a.contents.listeners('render-process-gone')[0];
    a.contents.emit('render-process-gone', {}, { reason: 'crashed' });
    expect(panels.anyOpen).toBe(false);
    a.contents.mainFrame = { isDestroyed: () => false }; panels.set(a.window, true); oldRetire();
    expect(panels.anyOpen).toBe(true);
    a.window.emit('closed'); expect(panels.anyOpen).toBe(false);
    expect(changes.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it('cleans up after destruction without reading invalid BrowserWindow getters', () => {
    const a = fixture(8105), panels = new AgentPanelResidency(vi.fn()); panels.set(a.window, true);
    a.window.isDestroyed = () => true;
    Object.defineProperty(a.window, 'webContents', { get: () => { throw new Error('Destroyed getter'); } });
    expect(() => a.window.emit('closed')).not.toThrow(); expect(panels.anyOpen).toBe(false);
  });

  it('prunes a rebound or inactive profile on the next update without affecting the other owner', () => {
    const a = fixture(8106), b = fixture(8107), changes = vi.fn(), panels = new AgentPanelResidency(changes);
    panels.set(a.window, true); panels.set(b.window, true);
    windowContextRegistry.bindWindow(a.window, { ...a.context, id: 'rebound', partition: 'persist:rebound' });
    expect(panels.anyOpen).toBe(true); expect(a.window.listenerCount('closed')).toBe(0);
    windowContextRegistry.bindWindow(b.window, { ...b.context, status: 'pending-deletion' }); expect(panels.anyOpen).toBe(false);
    expect(b.window.listenerCount('closed')).toBe(0); expect(changes.mock.calls).toEqual([[true], [false]]);
  });

  it('conserves an existing owner during a reversible close and its veto', () => {
    const a = fixture(8110), changes = vi.fn(), panels = new AgentPanelResidency(changes);
    panels.set(a.window, true); windowContextRegistry.beginWindowClose(a.window);
    expect(panels.anyOpen).toBe(true);
    expect(windowContextRegistry.cancelWindowClose(a.window)).toBe(true);
    expect(panels.anyOpen).toBe(true); expect(changes.mock.calls).toEqual([[true]]);
    a.window.emit('closed'); expect(panels.anyOpen).toBe(false);
  });

  it('refuses an unregistered or nonactive owner and closing it cannot remove another window', () => {
    const a = fixture(8108), b = fixture(8109), panels = new AgentPanelResidency(vi.fn());
    windowContextRegistry.unbindWindow(a.window); panels.set(a.window, true); expect(panels.anyOpen).toBe(false);
    panels.set(b.window, true); panels.set(a.window, false); expect(panels.anyOpen).toBe(true);
    panels.set(b.window, false); windowContextRegistry.beginWindowClose(b.window);
    panels.set(b.window, true); expect(panels.anyOpen).toBe(false);
  });
});


describe('immediate registry invalidation of model residency', () => {
  it.each(['unbind-window', 'unbind-renderer', 'rebind-profile', 'inactive-profile', 'clear'])(
    'retires the last owner immediately on %s without another IPC or getter', mutation => {
      const a = fixture(8201), changes = vi.fn(), panels = new AgentPanelResidency(changes);
      panels.set(a.window, true);
      switch (mutation) {
        case 'unbind-window': windowContextRegistry.unbindWindow(a.window); break;
        case 'unbind-renderer': windowContextRegistry.unbindWebContents(a.contents); break;
        case 'rebind-profile': windowContextRegistry.bindWindow(a.window, { ...a.context, id: 'next', partition: 'persist:next' }); break;
        case 'inactive-profile': windowContextRegistry.bindWebContents(a.contents, { ...a.context, status: 'pending-deletion' }); break;
        default: windowContextRegistry.clear();
      }
      // onChange must already have retired residency: do not query anyOpen,
      // which could hide a lazy-pruning regression.
      expect(changes.mock.calls).toEqual([[true], [false]]);
      expect(a.window.listenerCount('closed')).toBe(0);
      expect(a.contents.listenerCount('render-process-gone')).toBe(0);
    },
  );

  it('preserves another private owner and requires a fresh open after reactivation', () => {
    const a = fixture(8202), b = fixture(8203, 'private:panel'), changes = vi.fn(), panels = new AgentPanelResidency(changes);
    panels.set(a.window, true); panels.set(b.window, true);
    windowContextRegistry.unbindWindow(a.window);
    expect(changes.mock.calls).toEqual([[true]]);
    windowContextRegistry.unbindWindow(b.window);
    expect(changes.mock.calls).toEqual([[true], [false]]);
    windowContextRegistry.bindWindow(a.window, a.context); windowContextRegistry.activateWindow(a.window);
    expect(changes.mock.calls).toEqual([[true], [false]]);
    panels.set(a.window, true);
    expect(changes.mock.calls).toEqual([[true], [false], [true]]);
  });

  it('unsubscribes the registry observer after its last owner, and resubscribes once on reopen', () => {
    const subscribe = windowContextRegistry.subscribeChanges.bind(windowContextRegistry);
    const cleanup = vi.fn();
    const spy = vi.spyOn(windowContextRegistry, 'subscribeChanges').mockImplementation(listener => {
      const off = subscribe(listener); return () => { cleanup(); off(); };
    });
    const a = fixture(8204), panels = new AgentPanelResidency(vi.fn());
    panels.set(a.window, true); panels.set(a.window, true);
    expect(spy).toHaveBeenCalledTimes(1);
    windowContextRegistry.unbindWindow(a.window); expect(cleanup).toHaveBeenCalledTimes(1);
    windowContextRegistry.clear(); expect(cleanup).toHaveBeenCalledTimes(1);
    windowContextRegistry.bindWindow(a.window, a.context); windowContextRegistry.activateWindow(a.window);
    panels.set(a.window, true); expect(spy).toHaveBeenCalledTimes(2);
    panels.set(a.window, false); expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it('keeps a reversible close and veto resident without transient unload', () => {
    const a = fixture(8205), changes = vi.fn(), panels = new AgentPanelResidency(changes);
    panels.set(a.window, true);
    windowContextRegistry.beginWindowClose(a.window); windowContextRegistry.cancelWindowClose(a.window);
    expect(changes.mock.calls).toEqual([[true]]);
    windowContextRegistry.unbindWindow(a.window);
    expect(changes.mock.calls).toEqual([[true], [false]]);
  });
});

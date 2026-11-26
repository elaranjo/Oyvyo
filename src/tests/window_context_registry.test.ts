import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'events';
import { WindowContextRegistry } from '../profiles/window_context_registry';
import { createProfileContext, validateProfileMetadata, CURRENT_PROFILE_SCHEMA_VERSION } from '../profiles/schemas';

function makeMockWebContents(id: number) {
  const emitter = new EventEmitter() as any;
  emitter.id = id;
  let destroyed = false;
  emitter.isDestroyed = () => destroyed;
  emitter.destroy = () => {
    destroyed = true;
    emitter.emit('destroyed');
  };
  return emitter;
}

function makeMockWindow(id: number) {
  const contents = makeMockWebContents(id);
  let destroyed = false;
  return {
    id,
    webContents: contents,
    isDestroyed: () => destroyed,
    destroy: () => {
      destroyed = true;
      contents.destroy();
    },
  } as any;
}

function makeWindowWithDestroyedGetter(id: number) {
  const contents = makeMockWebContents(id);
  let destroyed = false;
  const window: Record<string, unknown> = {
    id,
    isDestroyed: () => destroyed,
    destroy: () => {
      destroyed = true;
      contents.destroy();
    },
  };
  Object.defineProperty(window, 'webContents', {
    get() {
      if (destroyed) throw new Error('Object has been destroyed');
      return contents;
    },
  });
  return window as any;
}

describe('Profile Foundation - WindowContextRegistry (Tasks 2.1 & 2.2)', () => {
  const context1 = createProfileContext(
    validateProfileMetadata({
      id: 'prof_windowtest0001',
      name: 'Profile 1',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'active',
      schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
    }),
    'persist:profile-prof_windowtest0001',
    true
  );

  const context2 = createProfileContext(
    validateProfileMetadata({
      id: 'prof_windowtest0002',
      name: 'Profile 2',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'active',
      schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
    }),
    'persist:profile-prof_windowtest0002',
    false
  );

  it('resolves different profile contexts for two simultaneous windows', () => {
    const reg = new WindowContextRegistry();
    const win1 = makeMockWindow(101);
    const win2 = makeMockWindow(102);

    reg.bindWindow(win1, context1);
    reg.bindWindow(win2, context2);

    expect(reg.getContextForWindow(win1)?.id).toBe(context1.id);
    expect(reg.getContextForWindow(win2)?.id).toBe(context2.id);

    expect(reg.getContextForSender(win1.webContents)?.name).toBe('Profile 1');
    expect(reg.getContextForSender(win2.webContents)?.name).toBe('Profile 2');
    expect(reg.getAllBrowserWindows()).toEqual([win1, win2]);
  });

  it('tracks monotonic per-window lifecycle revisions without crossing profile owners', () => {
    const reg = new WindowContextRegistry();
    const win1 = makeMockWindow(103);
    const win2 = makeMockWindow(104);
    reg.bindWindow(win1, context1);
    reg.bindWindow(win2, context2);

    expect(reg.getWindowLifecycle(win1)).toMatchObject({ ownerProfileId: context1.id, partition: context1.partition, state: 'opening', revision: 1 });
    expect(reg.getWindowLifecycle(win2)).toMatchObject({ ownerProfileId: context2.id, partition: context2.partition, state: 'opening', revision: 1 });
    expect(reg.activateWindow(win1, context1)).toBe(true);
    expect(reg.beginWindowClose(win1)).toBe(true);
    expect(reg.getWindowLifecycle(win1)).toMatchObject({ state: 'closing', revision: 3 });
    expect(reg.cancelWindowClose(win1)).toBe(true);
    expect(reg.getWindowLifecycle(win1)).toMatchObject({ state: 'active', revision: 4 });

    reg.unbindWindow(win1);
    expect(reg.getWindowLifecycle(win1)).toMatchObject({ state: 'closed', revision: 5 });
    expect(reg.getWindowLifecycle(win2)).toMatchObject({ ownerProfileId: context2.id, state: 'opening', revision: 1 });
  });

  it('returns each registered shell once and excludes destroyed or unowned windows', () => {
    const reg = new WindowContextRegistry();
    const win1 = makeMockWindow(111);
    const win2 = makeMockWindow(112);
    const unowned = makeMockWindow(113);

    reg.bindWindow(win1, context1);
    reg.bindWindow(win2, context2);
    win2.destroy();

    expect(reg.getAllBrowserWindows()).toEqual([win1]);
    expect(reg.getAllBrowserWindows()).not.toContain(unowned);
  });

  it('inherits owner profile context for child tab and popup WebContents', () => {
    const reg = new WindowContextRegistry();
    const tabContents = makeMockWebContents(201);
    const popupContents = makeMockWebContents(202);

    reg.bindWebContents(tabContents, context1);
    reg.bindWebContents(popupContents, context1);

    expect(reg.getContextForSender(tabContents)?.id).toBe(context1.id);
    expect(reg.getContextForSender(popupContents)?.id).toBe(context1.id);
  });

  it('automatically unbinds destroyed WebContents on destroyed event', () => {
    const reg = new WindowContextRegistry();
    const contents = makeMockWebContents(301);

    reg.bindWebContents(contents, context1);
    expect(reg.getContextForSender(contents)).toBeDefined();
    expect(reg.getRegisteredCount()).toBe(1);

    // Destroy webContents
    contents.destroy();
    expect(reg.getContextForSender(contents)).toBeUndefined();
    expect(reg.getRegisteredCount()).toBe(0);
  });

  it('unbinds a closed window without reading its invalid webContents getter', () => {
    const reg = new WindowContextRegistry();
    const win = makeWindowWithDestroyedGetter(302);
    reg.bindWindow(win, context1);
    const sender = win.webContents;

    win.destroy();
    expect(() => reg.unbindWindow(win)).not.toThrow();

    expect(reg.getRegisteredCount()).toBe(0);
    expect(reg.getWindowForSender(sender)).toBeUndefined();
  });

  it('returns undefined for unknown or null sender without throwing', () => {
    const reg = new WindowContextRegistry();
    expect(reg.getContextForSender(null)).toBeUndefined();
    expect(reg.getContextForSender(undefined)).toBeUndefined();

    const unknown = makeMockWebContents(999);
    expect(reg.getContextForSender(unknown)).toBeUndefined();
  });

  it('clears window ownership and profile contexts together', () => {
    const reg = new WindowContextRegistry();
    const win = makeMockWindow(404);
    reg.bindWindow(win, context1);

    reg.clear();

    expect(reg.getContextForWindow(win)).toBeUndefined();
    expect(reg.getContextForSender(win.webContents)).toBeUndefined();
    expect(reg.getWindowForSender(win.webContents)).toBeUndefined();
  });
});


describe('registry invalidation observer isolation', () => {
  it('publishes committed changes despite a failing observer and supports idempotent unsubscribe', () => {
    const reg = new WindowContextRegistry(), window = makeMockWindow(8900);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bad = reg.subscribeChanges(() => { throw new Error('PRIVATE_OBSERVER_DETAIL'); });
    const observed: Array<string | undefined> = [];
    const off = reg.subscribeChanges(() => observed.push(reg.getWindowLifecycle(window)?.state));
    const context = { id: 'public-fixture', partition: 'persist:public-fixture', status: 'active' } as any;
    try {
      reg.bindWindow(window, context); reg.activateWindow(window);
      expect(observed.at(-1)).toBe('active');
      reg.beginWindowClose(window); expect(observed.at(-1)).toBe('closing');
      reg.cancelWindowClose(window); expect(observed.at(-1)).toBe('active');
      reg.unbindWindow(window); expect(observed.at(-1)).toBe('closed');
      expect(warning.mock.calls.every(args => !JSON.stringify(args).includes('PRIVATE_OBSERVER_DETAIL'))).toBe(true);
      off(); off(); const count = observed.length; reg.clear(); expect(observed).toHaveLength(count);
    } finally { off(); bad(); warning.mockRestore(); }
  });
});

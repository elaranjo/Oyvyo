import { EventEmitter } from 'node:events';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
const handlers = vi.hoisted(() => new Map<string, any>());
vi.mock('electron', () => ({ ipcMain: { handle: (name: string, handler: any) => handlers.set(name, handler) } }));
import { RecoveredTaskDeliveryStore, registerRecoveredTaskDeliveryIpc } from '../main/recovered_task_delivery';
import { windowContextRegistry } from '../profiles/window_context_registry';

let serial = 1000;
function fixture(id = 'profile') {
  const context: any = { id, partition: `persist:profile-${id}`, status: 'active', name: 'Profile', isDefault: true };
  const frame = { parent: null, isDestroyed: () => false };
  const sender: any = Object.assign(new EventEmitter(), { id: ++serial, mainFrame: frame, isDestroyed: () => false });
  const owner: any = Object.assign(new EventEmitter(), { id: serial, webContents: sender, isDestroyed: () => false });
  windowContextRegistry.bindWindow(owner, context); windowContextRegistry.activateWindow(owner, context);
  const controller = new AbortController(), commit = vi.fn(async (_signal: AbortSignal, guard: () => boolean) => { expect(guard()).toBe(true); });
  return { context, owner, event: { sender, senderFrame: frame }, controller, commit,
    options: { context, owner, messageId: 'result-1', textSha256: 'a'.repeat(64), signal: controller.signal, isCurrent: () => true, commit } };
}
beforeEach(() => { handlers.clear(); windowContextRegistry.clear(); });
afterEach(() => { vi.useRealTimers(); windowContextRegistry.clear(); });
describe('visible recovered-answer delivery store', () => {
  it('requires publication and the exact owner/reference before one commit', async () => {
    const store = new RecoveredTaskDeliveryStore(), f = fixture(), ticket = store.prepare(f.options);
    expect(await store.confirm(f.context, f.owner, ticket.reference, () => true)).toBe(false); expect(f.commit).not.toHaveBeenCalled();
    ticket.published(); expect(await store.confirm(f.context, f.owner, ticket.reference, () => true)).toBe(true); expect(await ticket.done).toBe(true); expect(f.commit).toHaveBeenCalledTimes(1);
    expect(await store.confirm(f.context, f.owner, ticket.reference, () => true)).toBe(false); ticket.dispose();
  });
  it.each(['token', 'message', 'hash', 'context', 'partition', 'owner', 'caller', 'host'])('refuses %s mismatch without a commit', async mode => {
    const store = new RecoveredTaskDeliveryStore(), f = fixture(); let current = true; f.options.isCurrent = () => current;
    const ticket = store.prepare(f.options); ticket.published(); const reference = { ...ticket.reference };
    if (mode === 'token') reference.token = 'b'.repeat(64); if (mode === 'message') reference.messageId = 'other'; if (mode === 'hash') reference.textSha256 = 'b'.repeat(64);
    const context = mode === 'context' ? { ...f.context, id: 'other' } : mode === 'partition' ? { ...f.context, partition: 'private:session' } : f.context;
    if (mode === 'host') current = false;
    expect(await store.confirm(context, mode === 'owner' ? fixture().owner : f.owner, reference, () => mode !== 'caller')).toBe(false);
    expect(f.commit).not.toHaveBeenCalled(); ticket.dispose(); expect(await ticket.done).toBe(false);
  });
  it('deduplicates concurrent confirmations and lets native commit use its own deadline after a valid render receipt', async () => {
    vi.useFakeTimers(); const store = new RecoveredTaskDeliveryStore(), f = fixture(); let resolve!: () => void;
    const commit = vi.fn(() => new Promise<void>(r => { resolve = r; })); const ticket = store.prepare({ ...f.options, commit }, 10); ticket.published();
    const a = store.confirm(f.context, f.owner, ticket.reference, () => true), b = store.confirm(f.context, f.owner, ticket.reference, () => true);
    await vi.advanceTimersByTimeAsync(40_000); expect(commit).toHaveBeenCalledTimes(1); resolve(); expect(await a).toBe(true); expect(await b).toBe(true); expect(await ticket.done).toBe(true);
  });
  it('expires a missing renderer without a native write and refuses a late receipt', async () => {
    vi.useFakeTimers(); const store = new RecoveredTaskDeliveryStore(), f = fixture(), ticket = store.prepare(f.options, 10); ticket.published();
    await vi.advanceTimersByTimeAsync(11); expect(await ticket.done).toBe(false); expect(await store.confirm(f.context, f.owner, ticket.reference, () => true)).toBe(false); expect(f.commit).not.toHaveBeenCalled();
  });
  it('propagates shutdown abort to a commit and reports uncertainty without claiming rollback', async () => {
    const store = new RecoveredTaskDeliveryStore(), f = fixture(); let resolve!: () => void; let signal!: AbortSignal;
    const ticket = store.prepare({ ...f.options, commit: async s => { signal = s; await new Promise<void>(r => { resolve = r; }); } }); ticket.published();
    const pending = store.confirm(f.context, f.owner, ticket.reference, () => true); f.controller.abort(); expect(signal.aborted).toBe(true); expect(await ticket.done).toBe(false); resolve(); expect(await pending).toBe(false);
  });
  it('rechecks the caller/host during a delayed commit and retains only that profile on scoped cleanup', async () => {
    const store = new RecoveredTaskDeliveryStore(), f = fixture(); let caller = true, release!: () => void;
    const ticket = store.prepare({ ...f.options, commit: async (_signal, current) => { await new Promise<void>(r => { release = r; }); if (!current()) throw new Error('Retired caller'); } }); ticket.published();
    const pending = store.confirm(f.context, f.owner, ticket.reference, () => caller); caller = false; release(); expect(await pending).toBe(false); expect(await ticket.done).toBe(false);
    const next = store.prepare(f.options); next.published(); store.clear('another-profile'); expect(await store.confirm(f.context, f.owner, next.reference, () => true)).toBe(true);
  });
  it.each(['private', 'invalid-hash', 'aborted', 'inactive', 'timeout'])('rejects %s preparation', mode => {
    const store = new RecoveredTaskDeliveryStore(), f = fixture();
    if (mode === 'private') f.context.partition = 'private:session'; if (mode === 'inactive') f.context.status = 'deleted'; if (mode === 'aborted') f.controller.abort();
    expect(() => store.prepare({ ...f.options, ...(mode === 'invalid-hash' ? { textSha256: 'bad' } : {}) }, mode === 'timeout' ? 40_000 : 10_000)).toThrow(); store.clear();
  });
  it('refuses overflow without evicting unresolved deliveries', async () => {
    const store = new RecoveredTaskDeliveryStore(), f = fixture(); const tickets = Array.from({ length: 32 }, () => store.prepare(f.options));
    expect(() => store.prepare(f.options)).toThrow('unavailable'); store.clear(); expect(await Promise.all(tickets.map(t => t.done))).toEqual(Array(32).fill(false)); expect(f.commit).not.toHaveBeenCalled();
  });
});
describe('recovered answer confirmation profile IPC', () => {
  it('accepts the exact registered shell and rejects another window/profile/subframe and scope-forging fields', async () => {
    const store = new RecoveredTaskDeliveryStore(), f = fixture(), other = fixture('other'), ticket = store.prepare(f.options); ticket.published(); registerRecoveredTaskDeliveryIpc(store);
    const handler = handlers.get('agent-recovered-delivery-confirm');
    expect((await handler(other.event, ticket.reference)).success).toBe(false);
    expect((await handler({ ...f.event, senderFrame: { ...f.event.senderFrame, parent: {} } }, ticket.reference)).success).toBe(false);
    expect((await handler(f.event, { ...ticket.reference, profileId: 'profile' })).success).toBe(false); expect(f.commit).not.toHaveBeenCalled();
    expect((await handler(f.event, ticket.reference)).success).toBe(true); expect(await ticket.done).toBe(true);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { automaticOperationalCapture } from '../core/automatic_operational_capture';
import { AgentPrivateInputs } from '../security/agent_private_input';
const caps = ['agent.task-storage.v1', 'agent.checkpoint-write.v1', 'agent.checkpoint-dispatch.v1', 'agent.operational-capture.v1', 'agent.checkpoint-planning-budget.v1', 'agent.checkpoint-planning-progress.v1', 'agent.operation-ack.v1'];
function fixture() {
  const scope = { taskId: 'task', profileId: 'profile', tabId: 'tab' };
  const inputs = new AgentPrivateInputs({ ...scope, url: 'https://example.test' }); inputs.prepare('password="LIVE_REGISTRY_SECRET_123456"');
  const events: string[] = []; let owned = true, cancelled = false, fail = false;
  const raw: any = { status: { state: 'ready', capabilities: [...caps] } };
  for (const method of ['observeTask', 'nextTaskAction', 'recordTaskActionResult', 'assessTaskEffect', 'assessTaskCompletion', 'discardTaskAction', 'beginNativeToolAction']) {
    raw[method] = vi.fn(async () => { events.push(method); return { status: 'Planning' }; });
  }
  raw.writeTaskCheckpoint = vi.fn(async (_id, _mode, minimize, options) => {
    expect(options.isCurrent()).toBe(true);
    expect(minimize('Echo LIVE_REGISTRY_SECRET_123456')).toEqual({ text: 'Echo [redacted]', needs_user_input: true });
    if (fail) throw new Error('Synthetic write failure');
    events.push(options.dispatchActionId ? 'reserved' : 'persisted');
    return { phase: 'committed', revision: events.length };
  });
  const capture = automaticOperationalCapture(raw, { storage: { kind: 'normal', profile_id: 'profile' }, inputs,
    scope: () => scope, isCurrent: () => owned, isCancelled: () => cancelled });
  return { capture, raw, inputs, scope, events, revoke: () => { owned = false; }, cancel: () => { cancelled = true; }, fail: () => { fail = true; } };
}
describe('automatic operational checkpoint boundary', () => {
  it('requires all negotiated boundaries before a task can be admitted', () => {
    const f = fixture();
    for (const missing of caps) {
      f.raw.status.capabilities = caps.filter(cap => cap !== missing);
      expect(() => automaticOperationalCapture(f.raw, { storage: { kind: 'normal', profile_id: 'profile' }, inputs: f.inputs, scope: () => f.scope, isCurrent: () => true, isCancelled: () => false })).toThrow();
    }
  });
  it.each(['observeTask', 'nextTaskAction', 'recordTaskActionResult', 'assessTaskEffect', 'assessTaskCompletion', 'discardTaskAction', 'beginNativeToolAction'])('persists %s before its caller can continue', async method => {
    const f = fixture(); await f.capture.activate(); f.events.length = 0;
    await (f.capture.sidecar as any)[method]();
    expect(f.events).toEqual([method, 'persisted']);
  });
  it('requires explicit admission even when a caller directly accesses a mutation', async () => {
    const f = fixture(); await expect(f.capture.sidecar.nextTaskAction('task', { profileId: 'profile', tabId: 'tab' })).rejects.toThrow();
    expect(f.raw.nextTaskAction).not.toHaveBeenCalled();
  });
  it('does not permit a model recovery catch to bypass a failed write', async () => {
    const f = fixture(); await f.capture.activate(); f.fail();
    await expect(f.capture.sidecar.observeTask('task', {} as any)).rejects.toThrow();
    await expect(f.capture.sidecar.nextTaskAction('task', { profileId: 'profile', tabId: 'tab' })).rejects.toThrow();
    await expect(f.capture.reserveDispatch('action', () => true)).rejects.toThrow();
    expect(f.raw.nextTaskAction).not.toHaveBeenCalled(); expect(f.capture.failed).toBe(true);
  });
  it('vetoes reservation on lost ownership before any write and retains no execution grant', async () => {
    const f = fixture(); await f.capture.activate(); f.raw.writeTaskCheckpoint.mockClear(); f.revoke();
    await expect(f.capture.reserveDispatch('action', () => true)).rejects.toThrow(); expect(f.raw.writeTaskCheckpoint).not.toHaveBeenCalled();
  });
  it('waits for the reservation write before returning to the executor', async () => {
    const f = fixture(); await f.capture.activate(); let release!: () => void;
    f.raw.writeTaskCheckpoint.mockImplementationOnce(async () => { await new Promise<void>(resolve => { release = resolve; }); return { phase: 'committed' }; });
    let dispatched = false; const task = f.capture.reserveDispatch('action', () => true).then(() => { dispatched = true; });
    await vi.waitFor(() => expect(release).toBeTypeOf('function')); expect(dispatched).toBe(false);
    release(); await task; expect(dispatched).toBe(true);
  });
  it('retires delayed callbacks and rejects mutations after cancellation', async () => {
    for (const stop of ['close', 'cancel'] as const) {
      const f = fixture(); await f.capture.activate(); if (stop === 'close') f.capture.close(); else f.cancel();
      await expect(f.capture.sidecar.nextTaskAction('task', { profileId: 'profile', tabId: 'tab' })).rejects.toThrow(); expect(f.raw.nextTaskAction).not.toHaveBeenCalled();
    }
  });
  it('requires rebinding the registry before capturing a new tab scope', async () => {
    const f = fixture(); await f.capture.activate(); f.scope.tabId = 'foreign';
    await expect(f.capture.capture('scope-transfer')).rejects.toThrow();
  });
});

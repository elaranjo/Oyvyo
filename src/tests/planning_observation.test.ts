import { describe, it, expect, vi } from 'vitest';
import { rememberPlanningObservation, watchPlanningObservation, type PlanningReadOptions } from '../core/planning_observation';

const raw = (text = 'Public page') => ({ url: 'https://example.test/', title: 'Public', text, fields: [], width: 800, height: 600,
  scrollY: 0, scrollHeight: 600, documentStats: { documentId: 'a'.repeat(32), mutationEpoch: 0 } });
function fixture() {
  const page = {}, owner = {}; rememberPlanningObservation(page, raw());
  return { page, owner, isCurrent: () => true };
}
describe('host-only planning observation lease', () => {
  it('compares observed material state while ignoring observer epoch alone', async () => {
    const f = fixture(); let current = raw(); const watch = watchPlanningObservation({ ...f, read: async () => current });
    current.documentStats.mutationEpoch = 300;
    expect(await watch.check()).toBe('current');
    current = raw('Public receipt'); expect(await watch.check(true)).toBe('changed'); watch.close();
  });
  it('ignores unrelated rendered text churn during planning but invalidates task-relevant changes', async () => {
    const query = 'Abra detalhes do observatório e confira Safira azul';
    const initial = raw('Abrir detalhes\nAtualização de fundo: 0\nDetalhes do observatório\nSafira azul');
    const f = { page: {}, owner: {}, isCurrent: () => true };
    rememberPlanningObservation(f.page, initial, query);
    let current = { ...initial };
    const watch = watchPlanningObservation({ ...f, query, read: async () => current });
    current = { ...initial, text: 'Abrir detalhes\nAtualização de fundo: 1\nDetalhes do observatório\nSafira azul' };
    expect(await watch.check()).toBe('current');
    current = { ...current, text: 'Abrir detalhes\nAtualização de fundo: 2\nDetalhes do observatório\nSafira verde' };
    expect(await watch.check(true)).toBe('changed');
    watch.close();
  });
  it('recognizes private field changes without exporting values or fingerprints', async () => {
    const f = fixture(), original = { ...raw(), fields: [{ type: 'password', value: 'PRIVATE_A_4839' }] };
    rememberPlanningObservation(f.page, original);
    const watch = watchPlanningObservation({ ...f, read: async () => ({ ...original, fields: [{ type: 'password', value: 'PRIVATE_B_7642' }] }) });
    expect(await watch.check()).toBe('changed'); expect(JSON.stringify(watch)).toBe('{}'); watch.close();
  });
  it('holds the physical owner slot after timeout until the real read settles', async () => {
    const f = fixture(); let settle!: (value: unknown) => void, lease!: PlanningReadOptions;
    const first = watchPlanningObservation({ ...f, timeoutMs: 20, read: async options => { lease = options; return new Promise(resolve => { settle = resolve; }); } });
    expect(await first.check()).toBe('unavailable'); expect(lease.isCurrent()).toBe(false);
    const read = vi.fn(async () => raw()), second = watchPlanningObservation({ ...f, read });
    expect(await second.check()).toBe('unavailable'); expect(read).not.toHaveBeenCalled();
    settle(raw('Late unrelated content'));
    await vi.waitFor(async () => expect(await second.check()).toBe('current'));
    first.close(); second.close();
  });
  it('retires immediately on cancel and ignores late data without releasing the owner early', async () => {
    const f = fixture(); let settle!: (value: unknown) => void, lease!: PlanningReadOptions;
    const watch = watchPlanningObservation({ ...f, read: options => { lease = options; return new Promise(resolve => { settle = resolve; }); } });
    const check = watch.check(); await Promise.resolve(); watch.close();
    expect(await check).toBe('retired'); expect(lease.isCurrent()).toBe(false);
    const next = watchPlanningObservation({ ...f, read: async () => raw() });
    expect(await next.check()).toBe('unavailable'); settle(raw('Late receipt'));
    await vi.waitFor(async () => expect(await next.check()).toBe('current')); next.close();
  });
  it('does not let one physical owner block another', async () => {
    const f = fixture(); let settle!: (value: unknown) => void;
    const held = watchPlanningObservation({ ...f, read: () => new Promise(resolve => { settle = resolve; }) });
    const pending = held.check(); await Promise.resolve();
    const other = watchPlanningObservation({ ...f, owner: {}, read: async () => raw() });
    expect(await other.check()).toBe('current'); held.close(); expect(await pending).toBe('retired'); settle(raw()); other.close();
  });
  it('forces a new read after an older in-flight read when checking a delivered proposal', async () => {
    const f = fixture(); let settle!: (value: unknown) => void;
    const read = vi.fn().mockImplementationOnce(() => new Promise(resolve => { settle = resolve; })).mockResolvedValue(raw('New receipt'));
    const watch = watchPlanningObservation({ ...f, read });
    const first = watch.check(); await Promise.resolve(); const final = watch.check(true);
    settle(raw()); expect(await first).toBe('current'); expect(await final).toBe('changed'); expect(read).toHaveBeenCalledTimes(2); watch.close();
  });
  it('does not admit a read after cancellation before its first microtask', async () => {
    const f = fixture(), read = vi.fn(async () => raw()), watch = watchPlanningObservation({ ...f, read });
    const check = watch.check(); watch.close(); expect(await check).toBe('retired'); expect(read).not.toHaveBeenCalled();
  });
  it.each(['missing-baseline','invalid-deadline','read-error','malformed-read','foreign-document'] as const)('fails closed for %s', async mode => {
    const f = fixture(); if (mode === 'missing-baseline') f.page = {};
    const watch = watchPlanningObservation({ ...f, ...(mode === 'invalid-deadline' ? { timeoutMs: Infinity } : {}), read: async () => {
      if (mode === 'read-error') throw new Error('PRIVATE_RAW_ERROR');
      if (mode === 'malformed-read') return {};
      if (mode === 'foreign-document') return { ...raw(), documentStats: { documentId: 'b'.repeat(32) } };
      return raw();
    } });
    expect(await watch.check()).toBe(mode === 'foreign-document' ? 'changed' : 'unavailable'); watch.close();
  });
});

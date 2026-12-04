import { afterEach, describe, expect, it, vi } from 'vitest';
import { observePlanningActivity, parsePlanningActivity, planningActivityProgressPhase } from '../core/planning_activity';
const scope = { task_id: 'task', profile_id: 'profile', tab_id: 'tab', objective_revision: 1, generation: 2, observation_fingerprint: 'a'.repeat(64) };
const activity = { ...scope, phase: 'external_planning' };
const reply = (value: unknown = activity) => ({ type: 'planning_activity', payload: { target_request_id: 'request', activity: value } });
afterEach(() => vi.useRealTimers());
describe('request-bound planning display snapshots', () => {
  it.each([
    ['local_planning', 'planning'], ['external_planning', 'planning'],
    ['local_assistance_review', 'recovery'], ['external_assistance_review', 'recovery']
  ] as const)('displays %s as %s regardless of model location', (activity, expected) => {
    expect(planningActivityProgressPhase(activity)).toBe(expected);
  });
  it('accepts only the closed display fields and preserves null as no current inference', () => {
    expect(parsePlanningActivity(reply(), 'request', scope)).toEqual(activity);
    expect(Object.isFrozen(parsePlanningActivity(reply(), 'request', scope))).toBe(true);
    expect(parsePlanningActivity(reply(null), 'request', scope)).toBeNull();
    expect(parsePlanningActivity({ ...reply(), events: [] }, 'request', scope)).toBeUndefined();
    expect(parsePlanningActivity(reply({ ...activity, approved: true }), 'request', scope)).toBeUndefined();
  });
  it.each(Object.keys(scope))('rejects a foreign/stale %s without producing any authority', key => {
    expect(parsePlanningActivity(reply({ ...activity, [key]: typeof (scope as any)[key] === 'number' ? 99 : 'foreign' }), 'request', scope)).toBeUndefined();
  });
  it.each(['local_planning', 'external_planning', 'local_assistance_review', 'external_assistance_review'])('accepts %s without inferring model or transport identity', phase => {
    expect(parsePlanningActivity(reply({ ...activity, phase }), 'request', scope)?.phase).toBe(phase);
  });
  it.each([null, [], 'state', { toString: 'malformed' }, { approved: true }].map(value => [value] as [unknown]))('rejects malformed phase %j without throwing', phase => {
    expect(parsePlanningActivity(reply({ ...activity, phase }), 'request', scope)).toBeUndefined();
  });
  it('rejects another request, unknown fields and invalid scope representations', () => {
    expect(parsePlanningActivity(reply(), 'another', scope)).toBeUndefined();
    expect(parsePlanningActivity({ type: 'planning_activity', payload: { ...reply().payload, state: 'Completed' } }, 'request', scope)).toBeUndefined();
    for (const patch of [{ generation: Infinity }, { generation: 0 }, { profile_id: 'x'.repeat(129) }, { observation_fingerprint: 'not-a-fingerprint' }]) {
      expect(parsePlanningActivity(reply({ ...activity, ...patch }), 'request', { ...scope, ...patch })).toBeUndefined();
    }
  });
});
describe('bounded optional progress polling', () => {
  it('has one in-flight read and deduplicates a repeated phase', async () => {
    vi.useFakeTimers();let finish!: (value: unknown) => void;
    const read = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(reply());
    const receive = vi.fn(), stop = observePlanningActivity({ requestId: 'request', scope, isCurrent: () => true, read, receive });
    await vi.advanceTimersByTimeAsync(1200);expect(read).toHaveBeenCalledOnce();finish(reply());
    await vi.advanceTimersByTimeAsync(0);expect(receive).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(400);expect(receive).toHaveBeenCalledOnce();stop();
  });
  it('ignores an in-flight read after disposal and never polls again', async () => {
    vi.useFakeTimers();let finish!: (value: unknown) => void;
    const read = vi.fn(() => new Promise(resolve => { finish = resolve; })), receive = vi.fn();
    const stop = observePlanningActivity({ requestId: 'request', scope, isCurrent: () => true, read, receive });
    await vi.advanceTimersByTimeAsync(200);stop();finish(reply());await vi.advanceTimersByTimeAsync(1000);
    expect(receive).not.toHaveBeenCalled();expect(read).toHaveBeenCalledOnce();
  });
  it('retires permanently when the owner changes while the query is pending', async () => {
    vi.useFakeTimers();let current = true, finish!: (value: unknown) => void;
    const read = vi.fn(() => new Promise(resolve => { finish = resolve; })), receive = vi.fn();
    const stop = observePlanningActivity({ requestId: 'request', scope, isCurrent: () => current, read, receive });
    await vi.advanceTimersByTimeAsync(200);current = false;finish(reply());await vi.advanceTimersByTimeAsync(0);
    current = true;await vi.advanceTimersByTimeAsync(1000);expect(receive).not.toHaveBeenCalled();expect(read).toHaveBeenCalledOnce();stop();
  });
  it('does not turn an unavailable query or a failing observer into task work', async () => {
    vi.useFakeTimers();const read = vi.fn().mockRejectedValueOnce(new Error('Display unavailable')).mockResolvedValue(reply());
    const receive = vi.fn(() => { throw new Error('UI listener failed'); });
    const stop = observePlanningActivity({ requestId: 'request', scope, isCurrent: () => true, read, receive });
    await vi.advanceTimersByTimeAsync(1000);expect(receive).toHaveBeenCalledOnce();expect(read).toHaveBeenCalledTimes(3);stop();
  });
  it('backs off unchanged phases and promptly observes a later change without overlapping reads', async () => {
    vi.useFakeTimers();
    let phase = 'external_planning';
    const read = vi.fn(async () => reply({ ...scope, phase })), receive = vi.fn();
    const stop = observePlanningActivity({ requestId: 'request', scope, isCurrent: () => true, read, receive });
    await vi.advanceTimersByTimeAsync(50_000);
    expect(read.mock.calls.length).toBeLessThanOrEqual(55);
    expect(receive).toHaveBeenCalledTimes(1);
    phase = 'external_assistance_review';
    await vi.advanceTimersByTimeAsync(1_000);
    expect(receive).toHaveBeenCalledTimes(2);
    expect(receive).toHaveBeenLastCalledWith(expect.objectContaining({ phase }));
    const afterChange = read.mock.calls.length;
    await vi.advanceTimersByTimeAsync(200);
    expect(read).toHaveBeenCalledTimes(afterChange + 1);
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(read).toHaveBeenCalledTimes(afterChange + 1);
  });
});

import { describe, expect, it } from 'vitest';
import { BeforeUnloadCoordinator } from '../main/tab_close_coordinator';

describe('BeforeUnloadCoordinator', () => {
  it('stops a batch at the first unconfirmed page veto', () => {
    const coordinator = new BeforeUnloadCoordinator();
    coordinator.markPending('tab-2');
    expect(coordinator.planBatch(['tab-1', 'tab-2', 'tab-3'])).toEqual({
      attempted: ['tab-1'],
      cancelled: ['tab-2'],
    });
  });

  it('allows an explicit confirmation and keeps duplicate IDs idempotent', () => {
    const coordinator = new BeforeUnloadCoordinator();
    coordinator.markPending('tab-1');
    expect(coordinator.planBatch(['tab-1', 'tab-1', 'tab-2'], true)).toEqual({
      attempted: ['tab-1', 'tab-2'],
      cancelled: [],
    });
    coordinator.clear('tab-1');
    expect(coordinator.isPending('tab-1')).toBe(false);
  });
});

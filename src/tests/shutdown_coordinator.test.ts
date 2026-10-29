import { describe, expect, it, vi } from 'vitest';
import { ShutdownCoordinator } from '../main/shutdown_coordinator';

describe('ShutdownCoordinator', () => {
  it('shares concurrent lifecycle requests and skips work after completion', async () => {
    const coordinator = new ShutdownCoordinator();
    let release!: () => void;
    const operation = new Promise<void>((resolve) => { release = resolve; });
    const shutdown = vi.fn(() => operation);

    const first = coordinator.run(shutdown);
    const second = coordinator.run(shutdown);
    expect(second).toBe(first);
    expect(shutdown).toHaveBeenCalledOnce();
    release();
    await Promise.all([first, second]);
    await coordinator.run(shutdown);

    expect(coordinator.completed).toBe(true);
    expect(shutdown).toHaveBeenCalledOnce();
  });

  it('allows retry after a failed flush and marks complete only after success', async () => {
    const coordinator = new ShutdownCoordinator();
    const shutdown = vi.fn()
      .mockRejectedValueOnce(new Error('flush failed'))
      .mockResolvedValueOnce(undefined);

    await expect(coordinator.run(shutdown)).rejects.toThrow('flush failed');
    expect(coordinator.completed).toBe(false);
    await coordinator.run(shutdown);

    expect(coordinator.completed).toBe(true);
    expect(shutdown).toHaveBeenCalledTimes(2);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { AgentDataPolicyService } from '../security/agent_data_policy';
import type { ProfileContext } from '../profiles/schemas';

function context(id: string, partition = `persist:${id}`): ProfileContext {
  return { id, partition, name: id, isDefault: false, status: 'active' };
}

function storage() {
  const values = new Map<string, { allowRemoteScreenshots: boolean }>();
  const write = vi.fn(async (key: string, value: { allowRemoteScreenshots: boolean }) => { values.set(key, value); });
  const openStore = vi.fn(async (ctx: ProfileContext) => ({
    read: async () => values.get(ctx.id) ?? null,
    write: async (value: { allowRemoteScreenshots: boolean }) => write(ctx.id, value),
  }));
  return { values, write, openStore, factory: { openStore } as any };
}

describe('profile-scoped agent image exposure', () => {
  it('defaults to denied and does not inherit another profile grant', async () => {
    const service = new AgentDataPolicyService();
    await service.set(context('one'), true);
    expect(await service.get(context('one'))).toMatchObject({ allowRemoteScreenshots: true });
    expect(await service.get(context('two'))).toMatchObject({ allowRemoteScreenshots: false });
  });

  it('persists only the preference, loading it without reusing an old policy identity', async () => {
    const disk = storage();
    const first = new AgentDataPolicyService(disk.factory);
    const grant = await first.set(context('one'), true);
    expect(disk.values.get('one')).toEqual({ allowRemoteScreenshots: true });
    const restored = await new AgentDataPolicyService(disk.factory).get(context('one'));
    expect(restored.allowRemoteScreenshots).toBe(true);
    expect(restored.revision).not.toBe(grant.revision);
  });

  it('does not open a store or inherit consent in a private partition with the same profile ID', async () => {
    const disk = storage();
    const service = new AgentDataPolicyService(disk.factory);
    await service.set(context('one'), true);
    const privateContext = context('one', 'private:session');
    expect((await service.get(privateContext)).allowRemoteScreenshots).toBe(false);
    await service.set(privateContext, true);
    expect(disk.openStore).toHaveBeenCalledTimes(1);
    expect(disk.write).toHaveBeenCalledTimes(1);
  });

  it('publishes revocation before a slow disk write finishes', async () => {
    const disk = storage();
    const service = new AgentDataPolicyService(disk.factory);
    await service.set(context('one'), true);
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    disk.write.mockImplementationOnce(async () => blocked);
    const listener = vi.fn();
    service.subscribe(context('one'), listener);
    const pending = service.set(context('one'), false);
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    expect(service.current(context('one')).allowRemoteScreenshots).toBe(false);
    release();
    await pending;
  });

  it('fails closed for corrupt storage and rejects a stale authorized caller', async () => {
    const service = new AgentDataPolicyService({ openStore: async () => { throw new Error('Corrupt'); } } as any);
    expect((await service.get(context('one'))).allowRemoteScreenshots).toBe(false);
    await expect(service.set(context('one'), true, () => false)).rejects.toThrow('no longer authorized');
    expect(service.current(context('one')).allowRemoteScreenshots).toBe(false);
  });
});

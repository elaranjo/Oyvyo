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
    close: vi.fn(),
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

  it('revokes and forgets private consent on session release without touching normal consent', async () => {
    const service = new AgentDataPolicyService(), normal = context('one'), privateContext = context('one', 'private:session-one');
    await service.set(normal, true); await service.set(privateContext, true);
    const listener = vi.fn(); service.subscribe(privateContext, listener);
    service.releasePrivate(privateContext);
    expect(listener).toHaveBeenCalledOnce();
    expect(service.current(privateContext).allowRemoteScreenshots).toBe(false);
    expect((await service.get(privateContext)).allowRemoteScreenshots).toBe(false);
    expect(service.current(normal).allowRemoteScreenshots).toBe(true);
    expect(() => service.releasePrivate(normal)).toThrow('private');
  });

  it('rejects a private grant that was still pending when its session was released', async () => {
    const service = new AgentDataPolicyService(), privateContext = context('one', 'private:session-race');
    const pending = service.set(privateContext, true);
    service.releasePrivate(privateContext);
    await expect(pending).rejects.toThrow('scope');
    expect(service.current(privateContext).allowRemoteScreenshots).toBe(false);
  });

  it('invalidates a new private grant started by an observer during release', async () => {
    const service = new AgentDataPolicyService(), privateContext = context('one', 'private:session-observer');
    await service.set(privateContext, true);
    let pending: Promise<unknown> | undefined;
    service.subscribe(privateContext, () => { pending = service.set(privateContext, true); });
    service.releasePrivate(privateContext);
    expect(pending).toBeDefined(); await expect(pending).rejects.toThrow('scope');
    expect(service.current(privateContext).allowRemoteScreenshots).toBe(false);
  });

  it('retires only the deleted profile and rejects later policy access', async () => {
    const disk = storage(), service = new AgentDataPolicyService(disk.factory), removed = context('profile-a'), retained = context('profile-b');
    await service.set(removed, true); await service.set(retained, true);
    const listener = vi.fn(); service.subscribe(removed, listener);
    await service.retireProfile(removed.id);
    expect(listener).toHaveBeenCalledOnce(); expect(service.current(removed).allowRemoteScreenshots).toBe(false);
    expect(service.current(retained).allowRemoteScreenshots).toBe(true);
    await expect(service.get(removed)).rejects.toThrow('scope');
    await expect(service.set(removed, true)).rejects.toThrow('scope');
  });

  it('drains an in-flight grant before profile storage may be deleted', async () => {
    const disk = storage(), service = new AgentDataPolicyService(disk.factory), profile = context('profile-race');
    let release!: () => void;
    disk.write.mockImplementationOnce(async (key, value) => { await new Promise<void>(resolve => { release = resolve; }); disk.values.set(key, value); });
    const grant = service.set(profile, true), rejected = expect(grant).rejects.toThrow();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    let retired = false; const teardown = service.retireProfile(profile.id).then(() => { retired = true; });
    expect(service.current(profile).allowRemoteScreenshots).toBe(false); expect(retired).toBe(false);
    release(); await rejected; await teardown;
    expect(retired).toBe(true); expect(disk.values.get(profile.id)?.allowRemoteScreenshots).toBe(false);
  });

  it('drains a loading policy without publishing its old grant after retirement', async () => {
    let release!: () => void; const close = vi.fn();
    const service = new AgentDataPolicyService({ openStore: async () => ({
      read: async () => { await new Promise<void>(resolve => { release = resolve; }); return { allowRemoteScreenshots: true }; },
      write: async () => {}, close,
    }) } as any);
    const profile = context('profile-load'), loading = service.get(profile), rejected = expect(loading).rejects.toThrow('scope');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const retired = service.retireProfile(profile.id); release(); await rejected; await retired;
    expect(close).toHaveBeenCalledOnce(); expect(service.current(profile).allowRemoteScreenshots).toBe(false);
  });

  it('times out without releasing storage, then permits a safe retirement retry', async () => {
    const disk = storage(), service = new AgentDataPolicyService(disk.factory), profile = context('profile-timeout');
    let release!: () => void;
    disk.write.mockImplementationOnce(async (key, value) => { await new Promise<void>(resolve => { release = resolve; }); disk.values.set(key, value); });
    const grant = service.set(profile, true), rejected = expect(grant).rejects.toThrow();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await expect(service.retireProfile(profile.id, 10)).rejects.toThrow('timed out');
    expect(service.current(profile).allowRemoteScreenshots).toBe(false);
    release(); await rejected; await expect(service.retireProfile(profile.id, 1000)).resolves.toBeUndefined();
    expect(disk.values.get(profile.id)?.allowRemoteScreenshots).toBe(false);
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

  it('does not grant image egress while persistence is pending or after it fails', async () => {
    const disk = storage(), service = new AgentDataPolicyService(disk.factory), profile = context('pending');
    let reject!: (error: Error) => void;
    disk.write.mockImplementationOnce(async () => new Promise<void>((_resolve, fail) => { reject = fail; }));
    const pending = service.set(profile, true);
    const rejected = expect(pending).rejects.toThrow();
    await vi.waitFor(() => expect(reject).toBeTypeOf('function'));
    expect(service.current(profile).allowRemoteScreenshots).toBe(false);
    reject(new Error('Synthetic write failure')); await rejected;
    expect(service.current(profile).allowRemoteScreenshots).toBe(false);
  });

  it('does not activate or retain a grant when caller authorization expires during persistence', async () => {
    const disk = storage(), service = new AgentDataPolicyService(disk.factory), profile = context('stale');
    let release!: () => void, authorized = true;
    disk.write.mockImplementationOnce(async (key, value) => { await new Promise<void>(resolve => { release = resolve; }); disk.values.set(key, value); });
    const pending = service.set(profile, true, () => authorized);
    const rejected = expect(pending).rejects.toThrow();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    authorized = false; release(); await rejected;
    expect(service.current(profile).allowRemoteScreenshots).toBe(false);
    expect(disk.values.get('stale')?.allowRemoteScreenshots).toBe(false);
  });

  it('attempts to remove a grant when storage fails after writing it', async () => {
    const disk = storage(), service = new AgentDataPolicyService(disk.factory), profile = context('partial');
    disk.write.mockImplementationOnce(async (key, value) => { disk.values.set(key, value); throw new Error('Synthetic post-write failure'); });
    await expect(service.set(profile, true)).rejects.toThrow('persistence failed');
    expect(service.current(profile).allowRemoteScreenshots).toBe(false);
    expect(disk.values.get('partial')?.allowRemoteScreenshots).toBe(false);
  });

  it('does not revive a grant superseded by revocation during a slow write', async () => {
    const disk = storage(), service = new AgentDataPolicyService(disk.factory), profile = context('race');
    let release!: () => void;
    disk.write.mockImplementationOnce(async (key, value) => { await new Promise<void>(resolve => { release = resolve; }); disk.values.set(key, value); });
    const grant = service.set(profile, true), rejected = expect(grant).rejects.toThrow();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const previousRevision = service.current(profile).revision;
    const revoke = service.set(profile, false);
    await vi.waitFor(() => expect(service.current(profile).revision).not.toBe(previousRevision));
    expect(service.current(profile).allowRemoteScreenshots).toBe(false);
    release(); await rejected; await revoke;
    expect(service.current(profile).allowRemoteScreenshots).toBe(false);
    expect(disk.values.get('race')?.allowRemoteScreenshots).toBe(false);
  });

  it('notifies remaining observers even when one throws during policy changes', async () => {
    const service = new AgentDataPolicyService(), profile = context('observers'), second = vi.fn();
    service.subscribe(profile, () => { throw new Error('Synthetic observer failure'); });
    service.subscribe(profile, second);
    expect((await service.set(profile, true)).allowRemoteScreenshots).toBe(true);
    expect(second).toHaveBeenCalled(); second.mockClear();
    expect((await service.set(profile, false)).allowRemoteScreenshots).toBe(false);
    expect(second).toHaveBeenCalledOnce();
  });

  it('fails closed for corrupt storage and rejects a stale authorized caller', async () => {
    const service = new AgentDataPolicyService({ openStore: async () => { throw new Error('Corrupt'); } } as any);
    expect((await service.get(context('one'))).allowRemoteScreenshots).toBe(false);
    await expect(service.set(context('one'), true, () => false)).rejects.toThrow('no longer authorized');
    await expect(service.set(context('one'), true)).rejects.toThrow('storage unavailable');
    expect(service.current(context('one')).allowRemoteScreenshots).toBe(false);
  });
});

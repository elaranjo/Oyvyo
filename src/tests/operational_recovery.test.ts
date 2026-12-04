import { describe, expect, it, vi } from 'vitest';
import { parseOperationalRecoveryCatalog } from '../core/operational_recovery';
import { RustSidecarClient } from '../core/rust_sidecar_client';
const fixture = (): any => ({ schema_version: 1, profile_id: 'profile', entries: [{ task_id: 'task', objective_revision: 2, revision: 4,
  record_sha256: 'a'.repeat(64), objective: 'Compare public results', needs_user_input: false, stage: 'dispatch_reserved', disposition: 'suspended',
  budget: { action_used: 1, action_limit: 4, planning_used: 3, planning_limit: 32 }, active_owner: false }] });
describe('operational recovery catalog boundary', () => {
  it('copies advisory tokens, missing input and ownership without exposing executable fields', () => {
    const input = fixture(); input.entries[0].needs_user_input = true; input.entries[0].active_owner = true;
    const result = parseOperationalRecoveryCatalog(input, 'profile'); input.entries[0].objective = 'changed';
    expect(result.entries[0]).toMatchObject({ objective: 'Compare public results', needs_user_input: true, active_owner: true });
    expect(parseOperationalRecoveryCatalog({ schema_version: 1, profile_id: 'profile', entries: [] }, 'profile').entries).toEqual([]);
  });
  it.each(['profile', 'version', 'duplicate', 'overflow', 'unknown-command', 'budget', 'fraction', 'private-reference', 'oversized', 'terminal', 'digest', 'missing-field'])('rejects malformed %s catalog', kind => {
    const v = fixture(), e = v.entries[0];
    if (kind === 'profile') v.profile_id = 'other';
    if (kind === 'version') v.schema_version = 2;
    if (kind === 'duplicate') v.entries.push(structuredClone(e));
    if (kind === 'overflow') v.entries = Array.from({ length: 129 }, (_, i) => ({ ...e, task_id: `task-${i}` }));
    if (kind === 'unknown-command') e.command = { type: 'click' };
    if (kind === 'budget') e.budget.planning_used = 33;
    if (kind === 'fraction') e.revision = 1.5;
    if (kind === 'private-reference') e.objective = 'Use [private-input:expired]';
    if (kind === 'oversized') e.objective = 'é'.repeat(8193);
    if (kind === 'terminal') e.disposition = 'completed';
    if (kind === 'digest') e.record_sha256 = 'f'.repeat(63);
    if (kind === 'missing-field') delete e.active_owner;
    expect(() => parseOperationalRecoveryCatalog(v, 'profile')).toThrow();
  });
  it('refuses unsupported capabilities and invalid profile before transport', async () => {
    const client = new RustSidecarClient({ executablePath: '/unused-fixture-sidecar' }); const request = vi.spyOn(client, 'request');
    await expect(client.listOperationalRecovery('profile')).rejects.toThrow(/unsupported/);
    vi.spyOn(client, 'status', 'get').mockReturnValue({ state: 'ready', capabilities: ['profile.operational-recovery-catalog.v1'] });
    await expect(client.listOperationalRecovery('../other')).rejects.toThrow(/Invalid/);
    expect(request).not.toHaveBeenCalled();
  });
  it('checks response type and profile without turning an error into an empty catalog', async () => {
    const client = new RustSidecarClient({ executablePath: '/unused-fixture-sidecar' }); vi.spyOn(client, 'status', 'get').mockReturnValue({ state: 'ready', capabilities: ['profile.operational-recovery-catalog.v1'] });
    const request = vi.spyOn(client, 'request').mockResolvedValue({ type: 'operational_recovery_catalog', payload: { catalog: fixture() } });
    expect((await client.listOperationalRecovery('profile')).entries).toHaveLength(1);
    expect(request).toHaveBeenCalledWith('operational_recovery_list', { profile_id: 'profile' }, 10000);
    request.mockResolvedValue({ type: 'agent_rejected', payload: { code: 'corrupt' } });
    await expect(client.listOperationalRecovery('profile')).rejects.toThrow(/retain journal/);
    request.mockResolvedValue({ type: 'operational_recovery_catalog', payload: { catalog: { ...fixture(), profile_id: 'other' } } });
    await expect(client.listOperationalRecovery('profile')).rejects.toThrow(/Invalid/);
  });
});

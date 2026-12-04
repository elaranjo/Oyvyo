import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
vi.mock('electron', () => ({ app: { getPath: () => '/unused' } }));
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import { AgentDataPolicyService, registerAgentDataPolicyManifest } from '../security/agent_data_policy';

describe('screenshot policy recovery', () => {
  it.each([
    { kind: 'agent-data-policy', profileId: 'different-profile', schemaVersion: 1 },
    { kind: 'different-kind', profileId: 'policy-test', schemaVersion: 1 },
    { kind: 'agent-data-policy', profileId: 'policy-test', schemaVersion: '1' },
    { kind: 'agent-data-policy', profileId: 'policy-test', schemaVersion: 0 },
  ])('does not activate a grant from an envelope with invalid identity: %o', async envelope => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-policy-identity-'));
    const context = { id: 'policy-test', partition: 'persist:policy-test', name: 'Fixture', isDefault: false, status: 'active' as const };
    storeManifestRegistry.unlockForTesting(); registerAgentDataPolicyManifest();
    try {
      const storage = new ProfileStorageFactory({ baseDir: root });
      const file = storage.getStoreFilePath(context.id, 'agent-data-policy');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const content = JSON.stringify({ ...envelope, updatedAt: new Date().toISOString(), data: { allowRemoteScreenshots: true } });
      fs.writeFileSync(file, content);
      expect((await new AgentDataPolicyService(storage).get(context)).allowRemoteScreenshots).toBe(false);
      expect(fs.readFileSync(file, 'utf8')).toBe(content);
    } finally { storeManifestRegistry.clear(); fs.rmSync(root, { recursive: true, force: true }); }
  });
  it('does not revive an earlier grant from backup after a revoked policy becomes corrupt', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-policy-recovery-'));
    const context = { id: 'policy-test', partition: 'persist:policy-test', name: 'Fixture', isDefault: false, status: 'active' as const };
    storeManifestRegistry.unlockForTesting();
    registerAgentDataPolicyManifest();
    try {
      const storage = new ProfileStorageFactory({ baseDir: root }), service = new AgentDataPolicyService(storage);
      await service.set(context, true); await service.set(context, false);
      const file = storage.getStoreFilePath(context.id, 'agent-data-policy');
      expect(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8')).data.allowRemoteScreenshots).toBe(true);
      fs.writeFileSync(file, '{broken');
      const reloaded = new AgentDataPolicyService(new ProfileStorageFactory({ baseDir: root }));
      expect((await reloaded.get(context)).allowRemoteScreenshots).toBe(false);
      expect(fs.readFileSync(file, 'utf8')).toBe('{broken');
    } finally { storeManifestRegistry.clear(); fs.rmSync(root, { recursive: true, force: true }); }
  });
});

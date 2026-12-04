import { randomUUID } from 'crypto';
import type { ProfileContext } from '../profiles/schemas';
import type { ProfileStorageFactory, ProfileStoreHandle } from '../profiles/storage_factory';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';

export function registerAgentDataPolicyManifest(): void {
  if (storeManifestRegistry.hasStore('agent-data-policy')) return;
  storeManifestRegistry.registerStore({ kind: 'agent-data-policy', version: 1,
    description: 'Profile agent image exposure consent', recoverFromBackup: false, requireMatchingEnvelopeIdentity: true,
    validate: (data: unknown) => Boolean(data && typeof data === 'object' && typeof (data as { allowRemoteScreenshots?: unknown }).allowRemoteScreenshots === 'boolean') });
}

export interface AgentDataPolicy {
  profileId: string;
  revision: string;
  allowRemoteScreenshots: boolean;
}

/** Main-process owned. Renderer payloads never choose the profile or revision. */
export class AgentDataPolicyService {
  private readonly policies = new Map<string, AgentDataPolicy>();
  private readonly loading = new Map<string, Promise<AgentDataPolicy>>();
  private readonly handles = new Map<string, ProfileStoreHandle<{ allowRemoteScreenshots: boolean }>>();
  private readonly writes = new Map<string, Promise<void>>();
  private readonly listeners = new Map<string, Set<() => void>>();
  private readonly lifetimes = new Map<string, object>();
  private readonly retiredProfiles = new Set<string>();

  constructor(private readonly storage?: ProfileStorageFactory) {}

  async get(context: ProfileContext): Promise<AgentDataPolicy> {
    if (this.retiredProfiles.has(context.id)) throw new Error('Profile policy scope is no longer available');
    const cached = this.policies.get(this.key(context));
    if (cached) return { ...cached };
    let pending = this.loading.get(this.key(context));
    if (!pending) {
      pending = this.load(context).finally(() => this.loading.delete(this.key(context)));
      this.loading.set(this.key(context), pending);
    }
    return { ...await pending };
  }

  private key(context: ProfileContext): string { return `${context.id}:${context.partition}`; }

  private notify(key: string): void {
    for (const listener of this.listeners.get(key) ?? []) {
      try { listener(); } catch { /* One observer cannot prevent other revocations. */ }
    }
  }

  current(context: ProfileContext): AgentDataPolicy {
    if (this.retiredProfiles.has(context.id)) return { profileId: context.id, revision: 'retired', allowRemoteScreenshots: false };
    return { ...(this.policies.get(this.key(context)) ?? { profileId: context.id, revision: 'uninitialized', allowRemoteScreenshots: false }) };
  }

  async set(context: ProfileContext, allowRemoteScreenshots: boolean, isAuthorized: () => boolean = () => true): Promise<AgentDataPolicy> {
    if (this.retiredProfiles.has(context.id)) throw new Error('Profile policy scope is no longer available');
    const key = this.key(context);
    let lifetime = this.lifetimes.get(key);
    if (!lifetime) { lifetime = {}; this.lifetimes.set(key, lifetime); }
    await this.get(context);
    if (this.retiredProfiles.has(context.id) || this.lifetimes.get(key) !== lifetime) throw new Error('Profile policy scope is no longer available');
    const authorized = () => { try { return isAuthorized() === true; } catch { return false; } };
    if (!authorized()) throw new Error('Profile policy caller is no longer authorized');
    const pending = { profileId: context.id, revision: randomUUID(), allowRemoteScreenshots: false };
    // Revoke immediately, but publish a new grant only after persistence and
    // a fresh authorization check have both succeeded.
    this.policies.set(key, pending);
    this.notify(key);
    const publish = (): AgentDataPolicy => {
      if (this.policies.get(key)?.revision !== pending.revision) throw new Error('Profile policy update is no longer current');
      if (!allowRemoteScreenshots) return { ...pending };
      const granted = { profileId: context.id, revision: randomUUID(), allowRemoteScreenshots: true };
      this.policies.set(key, granted);
      this.notify(key);
      return { ...granted };
    };
    const handle = this.handles.get(key);
    if (this.storage && context.partition.startsWith('persist:') && !handle) throw new Error('Profile policy storage unavailable');
    if (handle) {
      let published: AgentDataPolicy | undefined;
      const write = (this.writes.get(key) ?? Promise.resolve()).catch(() => {}).then(async () => {
        if (this.policies.get(key)?.revision !== pending.revision || (allowRemoteScreenshots && !authorized())) throw new Error('Profile policy update is no longer current');
        try {
          await handle.write({ allowRemoteScreenshots });
        } catch {
          // The storage layer may fail after writing. Best-effort denial
          // prevents an unconfirmed grant from surviving a restart.
          if (allowRemoteScreenshots) {
            try { await handle.write({ allowRemoteScreenshots: false }); } catch { /* failure remains explicit */ }
          }
          throw new Error('Profile policy persistence failed');
        }
        if (allowRemoteScreenshots && (this.policies.get(key)?.revision !== pending.revision || !authorized())) {
          // If a grant was already written when its owner expired, persist a
          // denial before resolving; never publish that grant in memory.
          await handle.write({ allowRemoteScreenshots: false });
          throw new Error('Profile policy update is no longer current');
        }
        published = publish();
      });
      this.writes.set(key, write);
      try { await write; } finally { if (this.writes.get(key) === write) this.writes.delete(key); }
      return published!;
    }
    if (allowRemoteScreenshots && !authorized()) throw new Error('Profile policy update is no longer current');
    return publish();
  }

  subscribe(context: ProfileContext, listener: () => void): () => void {
    const profileId = this.key(context);
    const listeners = this.listeners.get(profileId) ?? new Set();
    listeners.add(listener);
    this.listeners.set(profileId, listeners);
    return () => { listeners.delete(listener); if (!listeners.size) this.listeners.delete(profileId); };
  }

  /** Private partitions are unique per session and must not retain consent. */
  releasePrivate(context: ProfileContext): void {
    if (!context.partition.startsWith('private:')) throw new Error('Expected private profile partition');
    const key = this.key(context);
    this.lifetimes.delete(key);
    this.policies.delete(key);
    this.notify(key);
    this.listeners.delete(key);
    this.policies.delete(key);
    this.lifetimes.delete(key);
  }

  /** Retire before deleting the profile's storage; no pending writer may
   * recreate data after the deletion coordinator removes its directory. */
  async retireProfile(profileId: string, timeoutMs = 30_000): Promise<void> {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) throw new Error('Profile policy retirement timeout is invalid');
    this.retiredProfiles.add(profileId);
    const prefix = `${profileId}:`;
    const keys = new Set([...this.policies.keys(), ...this.loading.keys(), ...this.handles.keys(), ...this.writes.keys(), ...this.listeners.keys(), ...this.lifetimes.keys()]);
    for (const key of keys) if (key.startsWith(prefix)) {
      this.lifetimes.delete(key); this.policies.delete(key); this.notify(key); this.listeners.delete(key);
    }
    const pending = Promise.allSettled([...this.loading.entries(), ...this.writes.entries()].filter(([key]) => key.startsWith(prefix)).map(([, work]) => work));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([pending, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Profile policy retirement timed out')), timeoutMs); })]);
    } finally { if (timer) clearTimeout(timer); }
    for (const key of keys) if (key.startsWith(prefix)) {
      this.handles.get(key)?.close(); this.handles.delete(key); this.policies.delete(key); this.lifetimes.delete(key);
    }
  }

  /** Global model settings changed. Invalidate in-flight grants in every
   * partition without changing any profile's saved consent preference. */
  invalidateModelConfiguration(): void {
    for (const [key, policy] of this.policies) {
      this.policies.set(key, { ...policy, revision: randomUUID() });
    }
    for (const key of this.listeners.keys()) this.notify(key);
  }

  private async load(context: ProfileContext): Promise<AgentDataPolicy> {
    let allowed = false;
    // Private contexts never open persistent policy handles or inherit grants.
    if (this.storage && context.partition.startsWith('persist:')) {
      try {
        const handle = await this.storage.openStore<{ allowRemoteScreenshots: boolean }>(context, 'agent-data-policy');
        this.handles.set(this.key(context), handle);
        allowed = (await handle.read())?.allowRemoteScreenshots === true;
      } catch { /* Missing/corrupt policy fails closed without logging contents. */ }
    }
    if (this.retiredProfiles.has(context.id)) throw new Error('Profile policy scope is no longer available');
    const policy = { profileId: context.id, revision: randomUUID(), allowRemoteScreenshots: allowed };
    this.policies.set(this.key(context), policy);
    return policy;
  }
}

let service = new AgentDataPolicyService();
export function configureAgentDataPolicies(storage: ProfileStorageFactory): void { service = new AgentDataPolicyService(storage); }
export function getAgentDataPolicies(): AgentDataPolicyService { return service; }

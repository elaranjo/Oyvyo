import { randomUUID } from 'crypto';
import type { ProfileContext } from '../profiles/schemas';
import type { ProfileStorageFactory, ProfileStoreHandle } from '../profiles/storage_factory';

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

  constructor(private readonly storage?: ProfileStorageFactory) {}

  async get(context: ProfileContext): Promise<AgentDataPolicy> {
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

  current(context: ProfileContext): AgentDataPolicy {
    return { ...(this.policies.get(this.key(context)) ?? { profileId: context.id, revision: 'uninitialized', allowRemoteScreenshots: false }) };
  }

  async set(context: ProfileContext, allowRemoteScreenshots: boolean, isAuthorized: () => boolean = () => true): Promise<AgentDataPolicy> {
    await this.get(context);
    if (!isAuthorized()) throw new Error('Profile policy caller is no longer authorized');
    const next = { profileId: context.id, revision: randomUUID(), allowRemoteScreenshots };
    // Publish revocation before waiting for disk I/O. A failed write must not
    // keep an old grant active during the current session.
    this.policies.set(this.key(context), next);
    for (const listener of this.listeners.get(this.key(context)) ?? []) listener();
    const key = this.key(context);
    const handle = this.handles.get(key);
    if (handle) {
      const write = (this.writes.get(key) ?? Promise.resolve()).catch(() => {}).then(() => handle.write({ allowRemoteScreenshots }));
      this.writes.set(key, write);
      try { await write; } finally { if (this.writes.get(key) === write) this.writes.delete(key); }
    }
    return { ...next };
  }

  subscribe(context: ProfileContext, listener: () => void): () => void {
    const profileId = this.key(context);
    const listeners = this.listeners.get(profileId) ?? new Set();
    listeners.add(listener);
    this.listeners.set(profileId, listeners);
    return () => { listeners.delete(listener); if (!listeners.size) this.listeners.delete(profileId); };
  }

  /** Global model settings changed. Invalidate in-flight grants in every
   * partition without changing any profile's saved consent preference. */
  invalidateModelConfiguration(): void {
    for (const [key, policy] of this.policies) {
      this.policies.set(key, { ...policy, revision: randomUUID() });
    }
    for (const listeners of this.listeners.values()) {
      for (const listener of listeners) listener();
    }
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
    const policy = { profileId: context.id, revision: randomUUID(), allowRemoteScreenshots: allowed };
    this.policies.set(this.key(context), policy);
    return policy;
  }
}

let service = new AgentDataPolicyService();
export function configureAgentDataPolicies(storage: ProfileStorageFactory): void { service = new AgentDataPolicyService(storage); }
export function getAgentDataPolicies(): AgentDataPolicyService { return service; }

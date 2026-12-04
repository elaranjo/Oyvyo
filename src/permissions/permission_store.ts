import type {
  PermissionCapability,
  PermissionDecision,
  StoredPermissionRecord,
  SitePermissionsStoreData,
} from './types';
import { canonicalizeOrigin, validatePartition } from './origin_resolver';
import type { ProfileStorageFactory, ProfileStoreHandle } from '../profiles/storage_factory';
import type { ProfileContext } from '../profiles/schemas';
import { safeErrorNameForLog } from '../security/log_redaction';

export interface PermissionStoreOptions {
  storageFactory?: ProfileStorageFactory;
  profileContext?: ProfileContext;
}

export class SitePermissionStore {
  private persistentStoreHandle: ProfileStoreHandle<SitePermissionsStoreData> | null = null;
  private persistentDecisionCache = new Map<string, StoredPermissionRecord>();
  // In-memory fallback if storage factory not provided (e.g. unit tests or isolated mode)
  private memoryPersistentFallback = new Map<string, StoredPermissionRecord>();
  // Transient grants (allow-once): key is `${partition}|${origin}|${capability}|${tabId || 'any'}`
  private transientGrants = new Map<string, { grantedAt: number }>();
  // Private partition store: key is `${partition}|${origin}|${capability}` -> StoredPermissionRecord
  private privatePartitionStore = new Map<string, StoredPermissionRecord>();

  constructor(private options: PermissionStoreOptions = {}) {}

  public async initialize(handle?: ProfileStoreHandle<SitePermissionsStoreData>): Promise<void> {
    if (handle) {
      this.persistentStoreHandle = handle;
      await this.loadPersistentDecisionCache();
      return;
    }

    if (this.options.storageFactory && this.options.profileContext) {
      try {
        this.persistentStoreHandle = await this.options.storageFactory.openStore<SitePermissionsStoreData>(
          this.options.profileContext,
          'permissions'
        );
        await this.loadPersistentDecisionCache();
      } catch (err) {
        console.warn('[SitePermissionStore] Could not open persistent permissions store, using memory fallback:', safeErrorNameForLog(err));
      }
    }
  }

  private getCompositeKey(partition: string, origin: string, capability: PermissionCapability): string {
    return `${partition}|${origin}|${capability}`;
  }

  private async loadPersistentDecisionCache(): Promise<void> {
    const data = await this.persistentStoreHandle?.read();
    this.persistentDecisionCache.clear();
    for (const record of Object.values(data?.records || {})) {
      if (record?.partition && record.origin && record.capability) {
        this.persistentDecisionCache.set(this.getCompositeKey(record.partition, record.origin, record.capability), record);
      }
    }
  }

  /** Synchronous view required by Electron's synchronous permission check callback. */
  public getDecisionSync(
    partition: string,
    rawOrigin: string,
    capability: PermissionCapability,
    tabId?: string
  ): PermissionDecision | null {
    const origin = canonicalizeOrigin(rawOrigin);
    if (!origin || !validatePartition(partition)) return null;
    const tabGrant = `${partition}|${origin}|${capability}|${tabId || 'any'}`;
    const sharedGrant = `${partition}|${origin}|${capability}|any`;
    if (this.transientGrants.has(tabGrant) || this.transientGrants.has(sharedGrant)) return 'allow-once';
    if (this.isPrivatePartition(partition)) {
      return this.privatePartitionStore.get(`${partition}|${origin}|${capability}`)?.decision ?? null;
    }
    const key = this.getCompositeKey(partition, origin, capability);
    const record = this.persistentDecisionCache.get(key) || this.memoryPersistentFallback.get(key);
    const legacy = this.memoryPersistentFallback.get(`${origin}|${capability}`);
    return (record || (legacy?.partition === partition ? legacy : undefined))?.decision ?? null;
  }

  private isPrivatePartition(partition: string): boolean {
    return partition.startsWith('private');
  }

  /**
   * Retrieves the current effective decision for a given partition, canonical origin, and capability.
   */
  public async getDecision(
    partition: string,
    rawOrigin: string,
    capability: PermissionCapability,
    tabId?: string
  ): Promise<PermissionDecision | null> {
    const origin = canonicalizeOrigin(rawOrigin);
    if (!origin || !validatePartition(partition)) {
      return null;
    }

    // 1. Check transient in-memory grant ('allow-once')
    const transientKeyWithTab = `${partition}|${origin}|${capability}|${tabId || 'any'}`;
    const transientKeyGlobal = `${partition}|${origin}|${capability}|any`;
    if (this.transientGrants.has(transientKeyWithTab) || this.transientGrants.has(transientKeyGlobal)) {
      return 'allow-once';
    }

    // 2. If private partition, check private in-memory store
    if (this.isPrivatePartition(partition)) {
      const privKey = `${partition}|${origin}|${capability}`;
      const record = this.privatePartitionStore.get(privKey);
      return record ? record.decision : null;
    }

    // 3. Persistent store (disk or memory fallback)
    const compositeKey = this.getCompositeKey(partition, origin, capability);
    if (this.persistentStoreHandle) {
      const data = await this.persistentStoreHandle.read();
      const records = data?.records || {};
      const legacyRecord = records[`${origin}|${capability}`];
      const record = records[compositeKey] || (legacyRecord?.partition === partition ? legacyRecord : undefined);
      return record ? record.decision : null;
    } else {
      const legacyRecord = this.memoryPersistentFallback.get(`${origin}|${capability}`);
      const record = this.memoryPersistentFallback.get(compositeKey) || (legacyRecord?.partition === partition ? legacyRecord : undefined);
      return record ? record.decision : null;
    }
  }

  /**
   * Sets a decision for an origin and capability.
   */
  public async setDecision(
    partition: string,
    rawOrigin: string,
    capability: PermissionCapability,
    decision: PermissionDecision,
    tabId?: string
  ): Promise<void> {
    const origin = canonicalizeOrigin(rawOrigin);
    if (!origin || !validatePartition(partition)) {
      throw new Error(`[SitePermissionStore] Invalid origin '${rawOrigin}' or partition '${partition}'.`);
    }

    if (decision === 'allow-once') {
      const transientKey = `${partition}|${origin}|${capability}|${tabId || 'any'}`;
      this.transientGrants.set(transientKey, { grantedAt: Date.now() });
      return;
    }

    const record: StoredPermissionRecord = {
      origin,
      partition,
      capability,
      decision,
      updatedAt: new Date().toISOString(),
    };

    // If private partition, write strictly to in-memory private store
    if (this.isPrivatePartition(partition)) {
      const privKey = `${partition}|${origin}|${capability}`;
      this.privatePartitionStore.set(privKey, record);
      return;
    }

    // Persistent partition
    const compositeKey = this.getCompositeKey(partition, origin, capability);
    if (this.persistentStoreHandle) {
      await this.persistentStoreHandle.update((current) => {
        const records = current?.records ? { ...current.records } : {};
        records[compositeKey] = record;
        return {
          version: 1,
          records,
        };
      });
      this.persistentDecisionCache.set(compositeKey, record);
    } else {
      this.memoryPersistentFallback.set(compositeKey, record);
    }
  }

  /**
   * Revokes a decision for a specific capability on an origin.
   */
  public async revokeDecision(
    partition: string,
    rawOrigin: string,
    capability: PermissionCapability
  ): Promise<boolean> {
    const origin = canonicalizeOrigin(rawOrigin);
    if (!origin || !validatePartition(partition)) return false;

    // 1. Clear any transient grants matching origin and capability
    for (const key of Array.from(this.transientGrants.keys())) {
      if (key.startsWith(`${partition}|${origin}|${capability}|`)) {
        this.transientGrants.delete(key);
      }
    }

    // 2. If private partition, delete from private store
    if (this.isPrivatePartition(partition)) {
      const privKey = `${partition}|${origin}|${capability}`;
      return this.privatePartitionStore.delete(privKey);
    }

    // 3. Persistent store
    const compositeKey = this.getCompositeKey(partition, origin, capability);
    const legacyKey = `${origin}|${capability}`;
    if (this.persistentStoreHandle) {
      let existed = false;
      await this.persistentStoreHandle.update((current) => {
        const legacyRecord = current?.records?.[legacyKey];
        const ownsLegacyRecord = legacyRecord?.partition === partition;
        if (!current?.records?.[compositeKey] && !ownsLegacyRecord) {
          return current || { version: 1, records: {} };
        }
        existed = true;
        const records = { ...(current?.records || {}) };
        delete records[compositeKey];
        if (ownsLegacyRecord) delete records[legacyKey];
        return {
          version: 1,
          records,
        };
      });
      this.persistentDecisionCache.delete(compositeKey);
      return existed;
    } else {
      const legacyRecord = this.memoryPersistentFallback.get(legacyKey);
      const deleted = this.memoryPersistentFallback.delete(compositeKey);
      this.persistentDecisionCache.delete(compositeKey);
      return legacyRecord?.partition === partition ? this.memoryPersistentFallback.delete(legacyKey) || deleted : deleted;
    }
  }

  /**
   * Lists all stored decisions for a partition (and optionally filtered by origin).
   */
  public async listDecisions(
    partition: string,
    rawOriginFilter?: string
  ): Promise<StoredPermissionRecord[]> {
    if (!validatePartition(partition)) return [];

    const originFilter = rawOriginFilter ? canonicalizeOrigin(rawOriginFilter) : null;

    if (this.isPrivatePartition(partition)) {
      const records: StoredPermissionRecord[] = [];
      for (const [key, record] of this.privatePartitionStore.entries()) {
        if (key.startsWith(`${partition}|`)) {
          if (!originFilter || record.origin === originFilter) {
            records.push(record);
          }
        }
      }
      return records;
    }

    if (this.persistentStoreHandle) {
      const data = await this.persistentStoreHandle.read();
      const records = Object.values(data?.records || {}).filter((record) => record.partition === partition);
      if (originFilter) {
        return records.filter((r) => r.origin === originFilter);
      }
      return records;
    } else {
      const records = Array.from(this.memoryPersistentFallback.values()).filter((record) => record.partition === partition);
      if (originFilter) {
        return records.filter((r) => r.origin === originFilter);
      }
      return records;
    }
  }

  /**
   * Clears transient one-time grants for a specific tab (on navigation/reload/close).
   */
  public clearTransientGrantsForTab(tabId: string): void {
    for (const key of Array.from(this.transientGrants.keys())) {
      if (key.endsWith(`|${tabId}`)) {
        this.transientGrants.delete(key);
      }
    }
  }

  /**
   * Clears all decisions and state for a private partition upon teardown.
   */
  public clearPrivatePartition(partition: string): void {
    for (const key of Array.from(this.privatePartitionStore.keys())) {
      if (key.startsWith(`${partition}|`)) {
        this.privatePartitionStore.delete(key);
      }
    }
    for (const key of Array.from(this.transientGrants.keys())) {
      if (key.startsWith(`${partition}|`)) {
        this.transientGrants.delete(key);
      }
    }
  }

  /**
   * Clear all transient grants globally.
   */
  public clearAllTransientGrants(): void {
    this.transientGrants.clear();
  }
}

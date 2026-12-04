import type { StoreManifest } from './schemas';

export type StoreMigrationFn = (fromVersion: number, data: unknown) => Promise<unknown> | unknown;
export type StoreValidatorFn = (data: unknown) => boolean;

export interface RegisteredStoreDefinition extends StoreManifest {
  migrate?: StoreMigrationFn;
  validate?: StoreValidatorFn;
  /** Some authorization stores must fail closed instead of restoring an older grant. */
  recoverFromBackup?: boolean;
  /** Authority-bearing stores must reject envelopes from another scope. */
  requireMatchingEnvelopeIdentity?: boolean;
}

/**
 * Manages the global registry of consumer store manifests.
 * Enforces pre-bootstrap registration, prevents duplicate store kinds,
 * and validates version compatibility.
 */
export class StoreManifestRegistry {
  private manifests = new Map<string, RegisteredStoreDefinition>();
  private locked = false;

  public register(definition: RegisteredStoreDefinition): void {
    this.registerStore(definition);
  }

  public registerStore(definition: RegisteredStoreDefinition): void {
    if (this.locked) {
      throw new Error(
        `[StoreManifestRegistry] Registration is locked. Cannot register store '${definition.kind}' after bootstrap.`
      );
    }

    if (!definition.kind || typeof definition.kind !== 'string' || !/^[a-z0-9_-]+$/i.test(definition.kind)) {
      throw new Error(`[StoreManifestRegistry] Invalid store kind: '${definition.kind}'.`);
    }

    if (this.manifests.has(definition.kind)) {
      throw new Error(
        `[StoreManifestRegistry] Duplicate store kind registered: '${definition.kind}'.`
      );
    }

    if (typeof definition.version !== 'number' || definition.version <= 0) {
      throw new Error(`[StoreManifestRegistry] Store '${definition.kind}' must have a positive version number.`);
    }

    if (
      definition.minSupportedVersion !== undefined &&
      (typeof definition.minSupportedVersion !== 'number' || definition.minSupportedVersion > definition.version)
    ) {
      throw new Error(
        `[StoreManifestRegistry] Store '${definition.kind}' minSupportedVersion (${definition.minSupportedVersion}) cannot exceed current version (${definition.version}).`
      );
    }

    this.manifests.set(definition.kind, { ...definition });
  }

  /**
   * Locks the manifest registry after initialization to prevent runtime mutations.
   */
  public lock(): void {
    this.locked = true;
  }

  /**
   * Unlocks the registry (useful for test resets).
   */
  public unlockForTesting(): void {
    this.locked = false;
  }

  public getManifest(kind: string): RegisteredStoreDefinition | undefined {
    return this.manifests.get(kind);
  }

  public listManifests(): RegisteredStoreDefinition[] {
    return Array.from(this.manifests.values());
  }

  public hasStore(kind: string): boolean {
    return this.manifests.has(kind);
  }

  public clear(): void {
    this.manifests.clear();
    this.locked = false;
  }
}

export const storeManifestRegistry = new StoreManifestRegistry();

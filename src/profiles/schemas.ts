export const CURRENT_PROFILE_SCHEMA_VERSION = 1;
export const CURRENT_REGISTRY_SCHEMA_VERSION = 1;

export type ProfileStatus = 'active' | 'pending-deletion' | 'deleted';

export interface ProfileMetadata {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  status: ProfileStatus;
  schemaVersion: number;
  avatar?: string;
  color?: string;
  customData?: Record<string, unknown>;
}

export interface ProfileContext {
  readonly id: string;
  readonly name: string;
  readonly partition: string;
  readonly isDefault: boolean;
  readonly status: ProfileStatus;
}

export interface ProfileRegistryData {
  version: number;
  defaultProfileId: string;
  activeProfileId: string;
  profiles: Record<string, ProfileMetadata>;
  lastUpdated: string;
}

export type MigrationStatus = 'pending' | 'completed' | 'failed';

export interface MigrationCheckpoint {
  domain: string;
  version: number;
  status: MigrationStatus;
  completedAt?: string;
  itemCount?: number;
  checksum?: string;
  error?: string;
}

export interface ProfileMigrationState {
  profileId: string;
  version: number;
  status: 'in-progress' | 'completed' | 'failed';
  checkpoints: Record<string, MigrationCheckpoint>;
  startedAt: string;
  completedAt?: string;
  error?: string;
}

export interface StoreManifest {
  kind: string;
  version: number;
  minSupportedVersion?: number;
  description?: string;
}

/**
 * Validates that an ID is a safe, opaque identifier.
 * Must match ^[a-zA-Z0-9_-]{8,64}$ and contain no path traversal characters.
 */
export function isValidProfileId(id: unknown): id is string {
  if (typeof id !== 'string' || !id) return false;
  // Reject traversal or path separators
  if (id.includes('/') || id.includes('\\') || id.includes('..') || id.includes(':') || id.includes('\0')) {
    return false;
  }
  return /^[a-zA-Z0-9_-]{8,64}$/.test(id);
}

/**
 * Validates status transitions for profile lifecycle.
 * Allowed: active -> pending-deletion -> deleted.
 * Disallowed: reviving deleted profile, skipping pending-deletion.
 */
export function isValidStatusTransition(from: ProfileStatus, to: ProfileStatus): boolean {
  if (from === to) return true;
  if (from === 'active' && to === 'pending-deletion') return true;
  if (from === 'pending-deletion' && to === 'deleted') return true;
  if (from === 'pending-deletion' && to === 'active') return true; // Cancellation of deletion
  return false;
}

/**
 * Validates ProfileMetadata structure and fields.
 */
export function validateProfileMetadata(data: unknown): ProfileMetadata {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid profile metadata: expected object.');
  }

  const meta = data as Partial<ProfileMetadata>;

  if (!isValidProfileId(meta.id)) {
    throw new Error(`Invalid profile metadata: ID '${meta.id}' is malformed or contains path-like characters.`);
  }

  if (typeof meta.name !== 'string' || meta.name.trim().length === 0 || meta.name.length > 100) {
    throw new Error('Invalid profile metadata: name must be a non-empty string under 100 chars.');
  }

  if (typeof meta.schemaVersion !== 'number' || meta.schemaVersion <= 0) {
    throw new Error('Invalid profile metadata: schemaVersion must be a positive integer.');
  }

  if (meta.schemaVersion > CURRENT_PROFILE_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported profile schema version: ${meta.schemaVersion} (current supported: ${CURRENT_PROFILE_SCHEMA_VERSION})`
    );
  }

  if (!['active', 'pending-deletion', 'deleted'].includes(meta.status as string)) {
    throw new Error(`Invalid profile metadata: status '${meta.status}' is not recognized.`);
  }

  if (typeof meta.createdAt !== 'string' || Number.isNaN(Date.parse(meta.createdAt))) {
    throw new Error('Invalid profile metadata: createdAt must be a valid ISO date string.');
  }

  if (typeof meta.updatedAt !== 'string' || Number.isNaN(Date.parse(meta.updatedAt))) {
    throw new Error('Invalid profile metadata: updatedAt must be a valid ISO date string.');
  }

  return {
    id: meta.id,
    name: meta.name.trim(),
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    status: meta.status as ProfileStatus,
    schemaVersion: meta.schemaVersion,
    avatar: meta.avatar,
    color: meta.color,
    customData: meta.customData,
  };
}

/**
 * Validates full ProfileRegistryData structure.
 */
export function validateProfileRegistry(data: unknown): ProfileRegistryData {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid registry data: expected object.');
  }

  const reg = data as Partial<ProfileRegistryData>;

  if (typeof reg.version !== 'number' || reg.version <= 0) {
    throw new Error('Invalid registry: version must be a positive integer.');
  }

  if (reg.version > CURRENT_REGISTRY_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported registry version: ${reg.version} (current supported: ${CURRENT_REGISTRY_SCHEMA_VERSION})`
    );
  }

  if (!reg.profiles || typeof reg.profiles !== 'object' || Array.isArray(reg.profiles)) {
    throw new Error('Invalid registry: profiles must be a key-value map.');
  }

  const validatedProfiles: Record<string, ProfileMetadata> = {};
  for (const [key, profileObj] of Object.entries(reg.profiles)) {
    if (!isValidProfileId(key)) {
      throw new Error(`Invalid registry: profile map key '${key}' is invalid.`);
    }
    const validated = validateProfileMetadata(profileObj);
    if (validated.id !== key) {
      throw new Error(`Registry mismatch: key '${key}' does not match profile ID '${validated.id}'.`);
    }
    validatedProfiles[key] = validated;
  }

  if (!isValidProfileId(reg.defaultProfileId) || !validatedProfiles[reg.defaultProfileId]) {
    throw new Error(`Invalid registry: defaultProfileId '${reg.defaultProfileId}' does not exist in profiles map.`);
  }

  if (!isValidProfileId(reg.activeProfileId) || !validatedProfiles[reg.activeProfileId]) {
    throw new Error(`Invalid registry: activeProfileId '${reg.activeProfileId}' does not exist in profiles map.`);
  }

  if (typeof reg.lastUpdated !== 'string' || Number.isNaN(Date.parse(reg.lastUpdated))) {
    throw new Error('Invalid registry: lastUpdated must be a valid ISO date string.');
  }

  return {
    version: reg.version,
    defaultProfileId: reg.defaultProfileId,
    activeProfileId: reg.activeProfileId,
    profiles: validatedProfiles,
    lastUpdated: reg.lastUpdated,
  };
}

/**
 * Creates an immutable ProfileContext from metadata and resolved partition.
 */
export function createProfileContext(
  meta: ProfileMetadata,
  partition: string,
  isDefault: boolean
): ProfileContext {
  return Object.freeze({
    id: meta.id,
    name: meta.name,
    partition,
    isDefault,
    status: meta.status,
  });
}

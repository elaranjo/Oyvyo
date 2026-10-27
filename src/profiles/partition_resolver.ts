import { isValidProfileId } from './schemas';

/**
 * Resolves a persistent, isolated Electron partition string from a validated profile ID.
 * Output format is strictly deterministic: `persist:profile-${profileId}`.
 * Prevents arbitrary string injection or renderer-controlled partition selection.
 */
export function resolveProfilePartition(profileId: string): string {
  if (!isValidProfileId(profileId)) {
    throw new Error(
      `[PartitionResolver] Cannot resolve partition: '${profileId}' is not a valid profile ID.`
    );
  }
  return `persist:profile-${profileId}`;
}

/**
 * Extracts and validates the profile ID from an existing partition string.
 * Returns undefined if partition is not a valid profile partition.
 */
export function extractProfileIdFromPartition(partition: string): string | undefined {
  if (typeof partition !== 'string' || !partition.startsWith('persist:profile-')) {
    return undefined;
  }
  const id = partition.slice('persist:profile-'.length);
  return isValidProfileId(id) ? id : undefined;
}

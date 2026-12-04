/** The sidecar may have committed even when the response was lost. */
export class ProfileStoreWriteOutcomeUnknownError extends Error {
  constructor() {
    super('Profile store write outcome is unknown; reconcile the stored value before retrying');
    this.name = 'ProfileStoreWriteOutcomeUnknownError';
  }
}

export function isProfileStoreWriteOutcomeUnknown(error: unknown): boolean {
  return error instanceof Error && error.name === 'ProfileStoreWriteOutcomeUnknownError';
}

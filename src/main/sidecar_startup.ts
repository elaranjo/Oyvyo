/** Starts the sidecar immediately and schedules provider synchronization after
 * the non-blocking credential read. Neither operation holds browser startup. */
export function startSidecarAndDeferCredentialSync(
  startSidecar: () => unknown,
  credentialsLoaded: Promise<unknown>,
  synchronizeCredentials: () => unknown,
  onCredentialLoadFailure: (error: unknown) => void,
): void {
  startSidecar();
  void credentialsLoaded.then(synchronizeCredentials).catch(onCredentialLoadFailure);
}

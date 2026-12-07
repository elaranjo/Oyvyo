export type VisualFrameReleasePoint = 'provider_assessment_complete' | 'capture_discarded';

export interface VisualFrameReferenceLease {
  retain(): void;
  release(releasePoint?: VisualFrameReleasePoint): void;
}

export interface OwnedVisualFrameReference {
  readonly imageBase64?: string;
  readonly fingerprint?: string;
  readonly lease?: VisualFrameReferenceLease;
  retire(releasePoint?: VisualFrameReleasePoint, clearFingerprint?: boolean): void;
}

/** Owns the host references to a capture while allowing its digest to outlive
 * the bytes when a later native recovery witness still needs comparison. */
export function ownVisualFrameReference(
  imageBase64: string,
  fingerprint: string,
  lease: VisualFrameReferenceLease,
): OwnedVisualFrameReference {
  let bytes: string | undefined = imageBase64;
  let digest: string | undefined = fingerprint;
  let currentLease: VisualFrameReferenceLease | undefined = lease;
  return {
    get imageBase64() { return bytes; },
    get fingerprint() { return digest; },
    get lease() { return currentLease; },
    retire(releasePoint = 'capture_discarded', clearFingerprint = true) {
      bytes = undefined;
      if (clearFingerprint) digest = undefined;
      currentLease?.release(releasePoint);
      currentLease = undefined;
    },
  };
}

/** Tracks long-lived host references; it does not imply heap zeroization. */
export function createVisualFrameReferenceLease(onRetired: (releasePoint: VisualFrameReleasePoint) => void): VisualFrameReferenceLease {
  let owners = 1;
  let retired = false;
  return {
    retain() {
      if (!retired) owners++;
    },
    release(releasePoint = 'capture_discarded') {
      if (retired) return;
      owners--;
      if (owners <= 0) {
        retired = true;
        onRetired(releasePoint);
      }
    },
  };
}

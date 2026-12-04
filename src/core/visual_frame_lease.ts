export type VisualFrameReleasePoint = 'provider_assessment_complete' | 'capture_discarded';

export interface VisualFrameReferenceLease {
  retain(): void;
  release(releasePoint?: VisualFrameReleasePoint): void;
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

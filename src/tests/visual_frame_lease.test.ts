import { describe, expect, it, vi } from 'vitest';
import { createVisualFrameReferenceLease, ownVisualFrameReference } from '../core/visual_frame_lease';

describe('visual frame host reference lease', () => {
  it('retires only after staged and pending owners both release the frame', () => {
    const onRetired = vi.fn();
    const lease = createVisualFrameReferenceLease(onRetired);

    lease.retain(); // pending effect assessment takes its own reference
    lease.release('capture_discarded'); // staged frame is cleared after handoff
    expect(onRetired).not.toHaveBeenCalled();

    lease.release('provider_assessment_complete');
    expect(onRetired).toHaveBeenCalledOnce();
    expect(onRetired).toHaveBeenCalledWith('provider_assessment_complete');
  });

  it('makes retirement idempotent and ignores retain after retirement', () => {
    const onRetired = vi.fn();
    const lease = createVisualFrameReferenceLease(onRetired);

    lease.release();
    lease.release('provider_assessment_complete');
    lease.retain();

    expect(onRetired).toHaveBeenCalledOnce();
    expect(onRetired).toHaveBeenCalledWith('capture_discarded');
  });

  it('releases image bytes once while optionally retaining the digest for a recovery witness', () => {
    const onRetired = vi.fn();
    const lease = createVisualFrameReferenceLease(onRetired);
    const capture = ownVisualFrameReference('base64-image', 'sha256-image', lease);

    expect(capture.imageBase64).toBe('base64-image');
    expect(capture.fingerprint).toBe('sha256-image');
    capture.retire('provider_assessment_complete', false);
    expect(capture.imageBase64).toBeUndefined();
    expect(capture.fingerprint).toBe('sha256-image');
    expect(capture.lease).toBeUndefined();
    expect(onRetired).toHaveBeenCalledOnce();
    capture.retire('capture_discarded');
    expect(onRetired).toHaveBeenCalledOnce();
  });

  it('clears both bytes and digest when a capture is discarded', () => {
    const capture = ownVisualFrameReference('base64-image', 'sha256-image', createVisualFrameReferenceLease(vi.fn()));
    capture.retire('capture_discarded');
    expect(capture.imageBase64).toBeUndefined();
    expect(capture.fingerprint).toBeUndefined();
  });
});

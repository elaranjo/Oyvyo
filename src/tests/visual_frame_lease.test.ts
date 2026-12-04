import { describe, expect, it, vi } from 'vitest';
import { createVisualFrameReferenceLease } from '../core/visual_frame_lease';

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
});

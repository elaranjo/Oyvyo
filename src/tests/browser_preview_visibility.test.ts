import { describe, expect, it } from 'vitest';
import { shouldAcceptTabPreviewUpdate, shouldDisplayTabPreview } from '../ui/browser_preview_visibility';

describe('browser preview visibility during agent tasks', () => {
  it('rejects a late static image while a task is active', () => {
    expect(shouldAcceptTabPreviewUpdate(true, 'data:image/png;base64,late', 'tab-1', 'tab-1')).toBe(false);
    expect(shouldDisplayTabPreview(true, 'data:image/png;base64,late')).toBe(false);
  });

  it('continues accepting preview clears and updates after the task ends', () => {
    expect(shouldAcceptTabPreviewUpdate(true, null, 'tab-1', 'tab-1')).toBe(true);
    expect(shouldAcceptTabPreviewUpdate(false, 'data:image/png;base64,live', 'tab-1', 'tab-1')).toBe(true);
    expect(shouldDisplayTabPreview(false, 'data:image/png;base64,live')).toBe(true);
  });

  it('ignores updates for a background tab', () => {
    expect(shouldAcceptTabPreviewUpdate(false, 'data:image/png;base64,other', 'tab-2', 'tab-1')).toBe(false);
  });
});

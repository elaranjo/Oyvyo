import { describe, expect, it, vi } from 'vitest';
import { VisualPerceptionLayer } from '../ai/visual_perception';

function makeBrowserManagerMock() {
  return {
    evaluate: vi.fn(),
  };
}

const markedStructure = [
  {
    id: 1,
    tagName: 'button',
    text: 'Submit',
    xpath: 'id("submit")',
    rect: { x: 90, y: 190, width: 20, height: 20 },
    center: { x: 100, y: 200 },
  },
  {
    id: 2,
    tagName: 'a',
    text: 'Home',
    xpath: 'id("home")',
    rect: { x: 10, y: 10, width: 30, height: 14 },
    center: { x: 25, y: 17 },
  },
];

describe('VisualPerceptionLayer', () => {
  it('markInteractiveElements stores returned marks and getElementById retrieves them', async () => {
    const bm = makeBrowserManagerMock();
    bm.evaluate.mockResolvedValue(markedStructure);

    const vp = new VisualPerceptionLayer(bm as never);
    const result = await vp.markInteractiveElements();

    expect(bm.evaluate).toHaveBeenCalledTimes(2);
    expect(result).toEqual(markedStructure);
    expect(vp.getElementById(1)).toEqual(markedStructure[0]);
    expect(vp.getElementById(2)).toEqual(markedStructure[1]);
    expect(vp.getElementById(99)).toBeUndefined();
  });

  it('markInteractiveElements returns [] when evaluate returns non-array', async () => {
    const bm = makeBrowserManagerMock();
    bm.evaluate.mockResolvedValue(undefined);

    const vp = new VisualPerceptionLayer(bm as never);
    const result = await vp.markInteractiveElements();

    expect(result).toEqual([]);
    expect(vp.getElementById(1)).toBeUndefined();
  });

  it('unmarkElements clears currentMarks', async () => {
    const bm = makeBrowserManagerMock();
    bm.evaluate.mockResolvedValue(markedStructure);

    const vp = new VisualPerceptionLayer(bm as never);
    await vp.markInteractiveElements();
    expect(vp.getElementById(1)).toBeDefined();

    await vp.unmarkElements();

    expect(vp.getElementById(1)).toBeUndefined();
    expect(vp.getElementById(2)).toBeUndefined();
  });

  it('does not reuse IDs across remarking generations', async () => {
    const browser = { evaluate: vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([{ id: 1, tagName: 'button', text: 'A', xpath: '', rect: { x: 0, y: 0, width: 1, height: 1 }, center: { x: 0, y: 0 } }])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([{ id: 2, tagName: 'button', text: 'B', xpath: '', rect: { x: 0, y: 0, width: 1, height: 1 }, center: { x: 0, y: 0 } }]),
    } as never;
    const layer = new VisualPerceptionLayer(browser);
    await layer.markInteractiveElements();
    await layer.markInteractiveElements();
    expect(layer.getElementById(1)).toBeUndefined();
    expect(layer.getElementById(2)).toBeDefined();
  });
});

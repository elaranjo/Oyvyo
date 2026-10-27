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

  it('resets IDs for each remarking generation', async () => {
    const browser = { evaluate: vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([{ id: 1, tagName: 'button', text: 'A', xpath: '', rect: { x: 0, y: 0, width: 1, height: 1 }, center: { x: 0, y: 0 } }])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([{ id: 2, tagName: 'button', text: 'B', xpath: '', rect: { x: 0, y: 0, width: 1, height: 1 }, center: { x: 0, y: 0 } }]),
    } as never;
    const layer = new VisualPerceptionLayer(browser);
    await layer.markInteractiveElements();
    await layer.markInteractiveElements();
    expect(layer.getElementById(1)).toBeDefined();
    expect(layer.getElementById(2)).toBeUndefined();
  });

  it('serializes every marker instead of truncating the model context', async () => {
    const browser = makeBrowserManagerMock();
    const marks = Array.from({ length: 61 }, (_, index) => ({
      id: index + 1,
      tagName: 'button',
      text: `Button ${index + 1}`,
      xpath: `button[${index + 1}]`,
      rect: { x: 0, y: index, width: 10, height: 10 },
      center: { x: 5, y: index + 5 },
    }));
    browser.evaluate.mockResolvedValue(marks);
    const layer = new VisualPerceptionLayer(browser as never);
    const result = await layer.markInteractiveElements();
    const context = layer.getContextPrompt(result);
    expect(context).toContain('[1]');
    expect(context).toContain('[61]');
  });

  it('passes composer intent through the marker context', () => {
    const layer = new VisualPerceptionLayer(makeBrowserManagerMock() as never);
    const context = layer.getContextPrompt([{
      id: 1,
      tagName: 'button',
      text: 'Start a post',
      semanticHint: 'compose-content',
      xpath: 'button[1]',
      rect: { x: 0, y: 0, width: 180, height: 48 },
      center: { x: 90, y: 24 },
    }]);
    expect(context).toContain('[1] <button intent=compose-content> "Start a post"');
  });

  it('scopes marker collection to the active modal surface', async () => {
    const browser = makeBrowserManagerMock();
    browser.evaluate.mockResolvedValue([]);
    const layer = new VisualPerceptionLayer(browser as never);

    await layer.markInteractiveElements();

    const expression = browser.evaluate.mock.calls[1][0] as string;
    expect(expression).toContain('role="alertdialog"');
    expect(expression).toContain('const rawItems = collectInteractive(modal || document, 0, 0)');
    expect(expression).toContain('[contenteditable]:not([contenteditable="false"])');
    expect(expression).toContain("host.style.position = 'fixed'");
  });

  it('can collect executable candidates without rendering visible markers', async () => {
    const browser = makeBrowserManagerMock();
    browser.evaluate.mockResolvedValue(markedStructure);
    const layer = new VisualPerceptionLayer(browser as never);

    await layer.markInteractiveElements({ renderMarkers: false });

    const expression = browser.evaluate.mock.calls[1][0] as string;
    expect(expression).toContain('const RENDER_MARKERS = false');
    expect(expression).toContain('RENDER_MARKERS ? (() =>');
    expect(layer.getElementById(1)).toEqual(markedStructure[0]);
  });

  it('restores the virtual cursor after a page observation replaces the document', async () => {
    const browser = makeBrowserManagerMock();
    browser.evaluate
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(undefined);
    const layer = new VisualPerceptionLayer(browser as never);

    await layer.updateVirtualCursor(120, 240, 'click');
    await layer.markInteractiveElements();

    expect(browser.evaluate).toHaveBeenCalledTimes(4);
    expect(browser.evaluate.mock.calls[3][0]).toContain('oyvyo-virtual-cursor');
    expect(browser.evaluate.mock.calls[3][0]).toContain("'translate3d(' + 120 + 'px, ' + 240");
  });

  it('getAllElements returns all marked elements', async () => {
    const bm = makeBrowserManagerMock();
    bm.evaluate.mockResolvedValue(markedStructure);
    const layer = new VisualPerceptionLayer(bm as never);
    await layer.markInteractiveElements();

    const all = layer.getAllElements();
    expect(all).toHaveLength(2);
    expect(all).toEqual(markedStructure);
  });

  it('findElementNear returns element within bounding box or closest by distance', async () => {
    const bm = makeBrowserManagerMock();
    bm.evaluate.mockResolvedValue(markedStructure);
    const layer = new VisualPerceptionLayer(bm as never);
    await layer.markInteractiveElements();

    // Inside markedStructure[0] rect: { x: 90, y: 190, width: 20, height: 20 }
    const inside = layer.findElementNear(95, 195);
    expect(inside?.id).toBe(1);

    // Near markedStructure[0] center { x: 100, y: 200 } by 15px
    const near = layer.findElementNear(105, 210, 48);
    expect(near?.id).toBe(1);

    // Too far from anything (> 48px)
    const far = layer.findElementNear(500, 500, 48);
    expect(far).toBeUndefined();
  });
});

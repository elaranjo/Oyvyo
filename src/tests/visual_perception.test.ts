import { describe, expect, it, vi } from 'vitest';
import { VisualPerceptionLayer } from '../ai/visual_perception';

function makeBrowserManagerMock() {
  const evaluate = vi.fn();
  return { evaluate, evaluateAgent: evaluate };
}

function isolatedFixture<T>(browser: T): T {
  const fixture = browser as T & { evaluate?: unknown; evaluateAgent?: unknown };
  fixture.evaluateAgent = fixture.evaluate;
  return fixture;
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
const scopedStructure = markedStructure.map((mark,index)=>({...mark,targetIdentity:(index+1).toString(16).padStart(32,'0')}));

function scopedFixture() {
  let revision = 4;
  const bm = { ...makeBrowserManagerMock(), getAgentScopeRevision: () => revision };
  bm.evaluate.mockResolvedValue(scopedStructure);
  const layer = new VisualPerceptionLayer(bm as never);
  return { bm, layer, change: () => { revision += 2; }, set: (value: number) => { revision = value; } };
}

it('retires every host mark reader after a scope roundtrip and admits only explicit reobservation',async()=>{
  const f=scopedFixture(),marks=await f.layer.markInteractiveElements();
  f.change();
  expect(f.layer.getElementById(1)).toBeUndefined();expect(f.layer.getAllElements()).toEqual([]);expect(f.layer.findElementNear(100,200)).toBeUndefined();
  f.bm.evaluate.mockClear();expect(await f.layer.isElementCurrent(1,'click',marks[0].observationId)).toBe(false);
  expect(await f.layer.isTextTargetFocused(1,marks[0].observationId!)).toBe(false);expect(await f.layer.readLiveInteractionContext(1,marks[0].observationId)).toBeUndefined();expect(f.bm.evaluate).not.toHaveBeenCalled();
  const current=await f.layer.markInteractiveElements();expect(current[0].observationId).not.toBe(marks[0].observationId);expect(f.layer.getElementById(1)).toBeDefined();
});
it.each(['actionability','text-focus','context'] as const)('rejects a scope roundtrip during awaited %s even with the same marks and client',async kind=>{
  const f=scopedFixture(),marks=await f.layer.markInteractiveElements();
  f.bm.evaluate.mockImplementation(async()=>{f.change();return kind==='context'?{active:true}:true;});
  const result=kind==='actionability'?await f.layer.isElementCurrent(1,'click',marks[0].observationId):kind==='text-focus'?await f.layer.isTextTargetFocused(1,marks[0].observationId!):await f.layer.readLiveInteractionContext(1,marks[0].observationId);
  expect(result).toBe(kind==='context'?undefined:false);expect(f.layer.getAllElements()).toEqual([]);
});
it.each(['clear','collect','cursor'] as const)('does not publish a collection after a scope change during %s',async phase=>{
  const f=scopedFixture();
  if(phase==='cursor'){
    await f.layer.updateVirtualCursor(10,10,'move');
    vi.spyOn(f.layer,'updateVirtualCursor').mockImplementation(async()=>{f.change();});
  }
  let calls=0;f.bm.evaluate.mockImplementation(async()=>{if(++calls===(phase==='clear'?1:2)&&phase!=='cursor')f.change();return scopedStructure;});
  await expect(f.layer.markInteractiveElements({requireCurrent:true})).rejects.toThrow('unavailable or superseded');expect(f.layer.getAllElements()).toEqual([]);
  if(phase==='cursor')expect(f.layer.updateVirtualCursor).toHaveBeenCalled();
});
it.each([NaN,Infinity,-1,1.5,Number.MAX_SAFE_INTEGER+1])('refuses invalid host scope revision %s',async revision=>{
  const f=scopedFixture();f.set(revision);await expect(f.layer.markInteractiveElements({requireCurrent:true})).rejects.toThrow('unavailable or superseded');expect(f.layer.getAllElements()).toEqual([]);
});

describe('VisualPerceptionLayer', () => {
  it('markInteractiveElements stores returned marks and getElementById retrieves them', async () => {
    const bm = makeBrowserManagerMock();
    bm.evaluate.mockResolvedValue(markedStructure);

    const vp = new VisualPerceptionLayer(isolatedFixture(bm) as never);
    const result = await vp.markInteractiveElements();

    expect(bm.evaluate).toHaveBeenCalledTimes(2);
    expect(result).toEqual(markedStructure.map(mark => expect.objectContaining(mark)));
    expect(vp.getElementById(1)).toEqual(expect.objectContaining(markedStructure[0]));
    expect(vp.getElementById(2)).toEqual(expect.objectContaining(markedStructure[1]));
    expect(vp.getElementById(99)).toBeUndefined();
  });

  it('rejects a reused ID from an older observation before querying the page', async () => {
    const bm = makeBrowserManagerMock(); bm.evaluate.mockResolvedValue(markedStructure);
    const layer = new VisualPerceptionLayer(isolatedFixture(bm) as never);
    const first = await layer.markInteractiveElements();
    const second = await layer.markInteractiveElements();
    expect(first[0].observationId).toEqual(expect.any(String));
    expect(second[0].observationId).not.toBe(first[0].observationId);
    bm.evaluate.mockResolvedValue(true);
    const calls = bm.evaluate.mock.calls.length;
    expect(await layer.isElementCurrent(1, 'click', first[0].observationId)).toBe(false);
    expect(await layer.readLiveInteractionContext(1, first[0].observationId)).toBeUndefined();
    expect(bm.evaluate).toHaveBeenCalledTimes(calls);
    expect(await layer.isElementCurrent(1, 'click', second[0].observationId)).toBe(true);
    expect(bm.evaluate.mock.calls.at(-1)?.[0]).toContain(second[0].observationId);
    await layer.unmarkElements();
    expect(await layer.isElementCurrent(1, 'click', second[0].observationId)).toBe(false);
  });

  it('discards an in-flight target check after marks are invalidated', async () => {
    const bm = makeBrowserManagerMock(); bm.evaluate.mockResolvedValue(markedStructure);
    const layer = new VisualPerceptionLayer(isolatedFixture(bm) as never);
    const marks = await layer.markInteractiveElements();
    let release!: (value: boolean) => void;
    bm.evaluate.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const checked = layer.isElementCurrent(1, 'click', marks[0].observationId);
    await layer.unmarkElements();
    release(true);
    expect(await checked).toBe(false);
  });

  it('leaves no executable cache when a new collection fails', async () => {
    const bm = makeBrowserManagerMock(); bm.evaluate.mockResolvedValue(markedStructure);
    const layer = new VisualPerceptionLayer(isolatedFixture(bm) as never);
    await layer.markInteractiveElements();
    bm.evaluate.mockRejectedValue(new Error('Context destroyed'));
    expect(await layer.markInteractiveElements()).toEqual([]);
    expect(layer.getAllElements()).toEqual([]);
  });

  it('does not install a delayed collection over a newer observation', async () => {
    let release!: (value: unknown) => void;
    let collections = 0;
    const bm = { evaluate: vi.fn(async (expression: string) => {
      if (!expression.includes('const RENDER_MARKERS')) return undefined;
      if (++collections === 1) return await new Promise(resolve => { release = resolve; });
      return markedStructure;
    }) };
    const layer = new VisualPerceptionLayer(isolatedFixture(bm) as never);
    const old = layer.markInteractiveElements();
    await vi.waitFor(() => expect(collections).toBe(1));
    const current = await layer.markInteractiveElements();
    release(markedStructure);
    expect(await old).toEqual([]);
    expect(layer.getElementById(1)?.observationId).toBe(current[0].observationId);
  });

  it('markInteractiveElements returns [] when evaluate returns non-array', async () => {
    const bm = makeBrowserManagerMock();
    bm.evaluate.mockResolvedValue(undefined);

    const vp = new VisualPerceptionLayer(isolatedFixture(bm) as never);
    const result = await vp.markInteractiveElements();

    expect(result).toEqual([]);
    expect(vp.getElementById(1)).toBeUndefined();
  });

  it('unmarkElements clears currentMarks', async () => {
    const bm = makeBrowserManagerMock();
    bm.evaluate.mockResolvedValue(markedStructure);

    const vp = new VisualPerceptionLayer(isolatedFixture(bm) as never);
    await vp.markInteractiveElements();
    expect(vp.getElementById(1)).toBeDefined();

    await vp.unmarkElements();

    expect(vp.getElementById(1)).toBeUndefined();
    expect(vp.getElementById(2)).toBeUndefined();
  });

  it('bounds best-effort overlay cleanup when the renderer never answers', async () => {
    vi.useFakeTimers();
    try {
      const bm = makeBrowserManagerMock();
      bm.evaluate.mockReturnValue(new Promise(() => {}));
      const layer = new VisualPerceptionLayer(isolatedFixture(bm) as never);
      const unmark = layer.unmarkElements();
      await vi.advanceTimersByTimeAsync(750);
      await expect(unmark).resolves.toBeUndefined();
      expect(bm.evaluate).toHaveBeenCalledWith(expect.any(String), { isCurrent: expect.any(Function), timeoutMs: 500 });

      const dismiss = layer.scheduleCursorDismissal();
      await vi.advanceTimersByTimeAsync(750);
      await expect(dismiss).resolves.toBeUndefined();
      expect(bm.evaluate).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets IDs for each remarking generation', async () => {
    const browser = { evaluate: vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([{ id: 1, tagName: 'button', text: 'A', xpath: '', rect: { x: 0, y: 0, width: 1, height: 1 }, center: { x: 0, y: 0 } }])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([{ id: 2, tagName: 'button', text: 'B', xpath: '', rect: { x: 0, y: 0, width: 1, height: 1 }, center: { x: 0, y: 0 } }]),
    } as never;
    const layer = new VisualPerceptionLayer(isolatedFixture(browser));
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
    const layer = new VisualPerceptionLayer(isolatedFixture(browser) as never);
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
    const layer = new VisualPerceptionLayer(isolatedFixture(browser) as never);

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
    const layer = new VisualPerceptionLayer(isolatedFixture(browser) as never);

    await layer.markInteractiveElements({ renderMarkers: false });

    const expression = browser.evaluate.mock.calls[1][0] as string;
    expect(expression).toContain('const RENDER_MARKERS = false');
    expect(expression).toContain('RENDER_MARKERS ? (() =>');
    expect(layer.getElementById(1)).toEqual(expect.objectContaining(markedStructure[0]));
  });

  it('restores the virtual cursor after a page observation replaces the document', async () => {
    const browser = makeBrowserManagerMock();
    browser.evaluate
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(undefined);
    const layer = new VisualPerceptionLayer(isolatedFixture(browser) as never);

    await layer.updateVirtualCursor(120, 240, 'click');
    await layer.markInteractiveElements();

    expect(browser.evaluate).toHaveBeenCalledTimes(4);
    expect(browser.evaluate.mock.calls[3][0]).toContain('oyvyo-virtual-cursor');
    expect(browser.evaluate.mock.calls[3][0]).toContain("'translate3d(' + 120 + 'px, ' + 240");
  });

  it('getAllElements returns all marked elements', async () => {
    const bm = makeBrowserManagerMock();
    bm.evaluate.mockResolvedValue(markedStructure);
    const layer = new VisualPerceptionLayer(isolatedFixture(bm) as never);
    await layer.markInteractiveElements();

    const all = layer.getAllElements();
    expect(all).toHaveLength(2);
    expect(all).toEqual(markedStructure.map(mark => expect.objectContaining(mark)));
  });

  it('findElementNear returns element within bounding box or closest by distance', async () => {
    const bm = makeBrowserManagerMock();
    bm.evaluate.mockResolvedValue(markedStructure);
    const layer = new VisualPerceptionLayer(isolatedFixture(bm) as never);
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
  it('rejects unavailable strict acquisition rather than calling an unknown capture empty', async () => {
    const browser = makeBrowserManagerMock(); browser.evaluate.mockResolvedValue(undefined);
    const perception = new VisualPerceptionLayer(browser as never);
    await expect(perception.markInteractiveElements({ renderMarkers: false, requireCurrent: true })).rejects.toThrow('unavailable or superseded');
    expect(perception.getElementById(1)).toBeUndefined();
  });
  it('synchronously fences late target cache population after invalidation', async () => {
    const browser = makeBrowserManagerMock(); let release!: (value: any) => void;
    browser.evaluate.mockImplementation(async (expression: string) => expression.includes('const RENDER_MARKERS') ?
      new Promise(resolve => { release=resolve; }) : undefined);
    const perception = new VisualPerceptionLayer(browser as never);
    const pending = perception.markInteractiveElements({ renderMarkers: false, requireCurrent: true, suppressCursorRestore: true });
    const rejected = expect(pending).rejects.toThrow('unavailable or superseded');
    await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
    perception.invalidateObservation(); release(markedStructure); await rejected;
    expect(perception.getElementById(1)).toBeUndefined();
  });
  it('does not restore presentation inside a target acquisition window', async () => {
    const browser = makeBrowserManagerMock(); browser.evaluate.mockResolvedValue(markedStructure.map((mark,index)=>({...mark,targetIdentity:(index?'b':'a').repeat(32)})));
    const perception = new VisualPerceptionLayer(browser as never);
    (perception as any).lastCursorPosition={ x:1,y:1,action:'move' };
    const update = vi.spyOn(perception,'updateVirtualCursor').mockResolvedValue(undefined);
    await perception.markInteractiveElements({ renderMarkers:false,requireCurrent:true,suppressCursorRestore:true });
    expect(update).not.toHaveBeenCalled();
  });
  it.each(['missing','duplicate'])('rejects %s private identities during strict collection', async mode=>{
    const browser=makeBrowserManagerMock();browser.evaluate.mockResolvedValue(markedStructure.map(mark=>({...mark,...(mode==='duplicate'?{targetIdentity:'a'.repeat(32)}:{})})));
    const perception=new VisualPerceptionLayer(browser as never);
    await expect(perception.markInteractiveElements({renderMarkers:false,requireCurrent:true})).rejects.toThrow('unavailable or superseded');
    expect(perception.getAllElements()).toEqual([]);
  });

});

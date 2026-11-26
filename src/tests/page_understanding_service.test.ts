import { structureSnapshot } from './fixtures/page_structure_fixture';
import { describe, expect, it, vi } from 'vitest';
import { PageUnderstandingService } from '../ai/page_understanding_service';
import type { BrowserManager } from '../core/browser_manager';

describe('PageUnderstandingService', () => {
  it.each([-1, 7999, NaN, 2_000_001])('rejects an invalid explicit read budget %s', maxReadChars => {
    expect(() => new PageUnderstandingService({} as BrowserManager, { maxReadChars })).toThrow('Invalid structural read budget');
  });

  it.each([{ group: 'blocks', index: -1 }, { group: 'blocks', index: 60 }, { group: 'other', index: 0 }, { group: 'blocks', index: 0, selector: '#private' }])('rejects an untrusted structural capture hint before acquisition: %j', async hint => {
    const manager = { ensureConnection: vi.fn(), evaluateAgent: vi.fn(), getCurrentProfileId: () => 'profile', getCurrentTabId: () => 'tab' };
    const service = new PageUnderstandingService(manager as unknown as BrowserManager);
    await expect(service.captureForAgent({ profileId: 'profile', tabId: 'tab' }, hint as any)).rejects.toThrow('Invalid structural capture hint');
    expect(manager.ensureConnection).not.toHaveBeenCalled(); expect(manager.evaluateAgent).not.toHaveBeenCalled();
  });

  it.each(['disabled', 'wrong-tab'])('does not acquire raw evidence when agent capture is %s', async mode => {
    const manager = { getCurrentProfileId: () => 'profile', getCurrentTabId: () => 'tab',
      ensureConnection: vi.fn(), evaluateAgent: vi.fn(), evaluate: vi.fn() };
    const service = new PageUnderstandingService(manager as unknown as BrowserManager, {}, mode !== 'disabled');
    expect(await service.captureForAgent({ profileId: 'profile', tabId: mode === 'wrong-tab' ? 'foreign' : 'tab' })).toBeNull();
    expect(manager.ensureConnection).not.toHaveBeenCalled();
    expect(manager.evaluateAgent).not.toHaveBeenCalled();
    expect(manager.evaluate).not.toHaveBeenCalled();
    expect(service.getCurrentSnapshot()).toBeUndefined();
  });
  it('initializes AX once when root lookup requires enable and reuses an active domain', async () => {
    const raw = structureSnapshot(); let enabled = false;
    const enable = vi.fn(async () => { enabled = true; });
    const getRootAXNode = vi.fn(async () => { if (!enabled) throw new Error('Accessibility must be enabled'); return { node: { nodeId: 'root', role: { value: 'RootWebArea' }, childIds: [] } }; });
    const manager = { evaluateAgent: async () => raw, getCurrentProfileId: () => 'profile', getCurrentTabId: () => 'tab',
      ensureConnection: async () => ({ Accessibility: { enable, getRootAXNode, getChildAXNodes: vi.fn() } }),
      captureAgentDocument: async () => ({ frameId: 'frame' }), isAgentDocumentCurrent: async () => true };
    const service = new PageUnderstandingService(manager as unknown as BrowserManager);
    expect((await service.captureForAgent({ profileId: 'profile', tabId: 'tab' }))?.accessibilityTree).toHaveLength(1);
    expect((await service.captureForAgent({ profileId: 'profile', tabId: 'tab' }))?.accessibilityTree).toHaveLength(1);
    expect(enable).toHaveBeenCalledTimes(1); expect(getRootAXNode).toHaveBeenCalledTimes(3);
  });
  it('bounds AX traversal without expanding inline text boxes and preserves semantic state', async () => {
    const raw = structureSnapshot();
    const leaf = { nodeId: 'text', role: { value: 'StaticText' }, name: { value: 'Rendered passage' }, childIds: Array.from({ length: 40000 }, (_, i) => String(i)) };
    const getChildAXNodes = vi.fn(async ({ id }: any) => { expect(id).toBe('root'); return { nodes: [leaf, (raw.accessibilityTree![0] as any)] }; });
    const manager = { evaluateAgent: async () => raw, getCurrentProfileId: () => 'profile', getCurrentTabId: () => 'tab',
      ensureConnection: async () => ({ Accessibility: { getRootAXNode: async () => ({ node: { nodeId: 'root', role: { value: 'RootWebArea' }, childIds: ['text','private-ax-node'] } }), getChildAXNodes } }),
      captureAgentDocument: async () => ({ frameId: 'frame' }), isAgentDocumentCurrent: async () => true };
    const snapshot = await new PageUnderstandingService(manager as unknown as BrowserManager).captureForAgent({ profileId: 'profile', tabId: 'tab' });
    expect(getChildAXNodes).toHaveBeenCalledTimes(1);
    expect(getChildAXNodes).toHaveBeenCalledWith({ id: 'root', frameId: 'frame' });
    expect(snapshot?.partialReason).toContain('bounded-ax-tree');
    expect(snapshot?.accessibilityTree).toHaveLength(3);
    expect(JSON.stringify(snapshot?.accessibilityTree)).not.toContain('childIds');
    expect(JSON.stringify(snapshot?.accessibilityTree)).toContain('Rendered passage');
    expect(JSON.stringify(snapshot?.accessibilityTree)).toContain('focused');
  });
  it('limits a wide AX tree to 256 nodes', async () => {
    const raw = structureSnapshot(), nodes = Array.from({ length: 1000 }, (_, i) => ({ nodeId: String(i), role: { value: 'button' }, name: { value: 'Public control' } }));
    const manager = { evaluateAgent: async () => raw, getCurrentProfileId: () => 'profile', getCurrentTabId: () => 'tab',
      ensureConnection: async () => ({ Accessibility: { getRootAXNode: async () => ({ node: { nodeId: 'root', role: { value: 'RootWebArea' }, childIds: nodes.map(node => node.nodeId) } }), getChildAXNodes: async () => ({ nodes }) } }),
      captureAgentDocument: async () => ({ frameId: 'frame' }), isAgentDocumentCurrent: async () => true };
    const snapshot = await new PageUnderstandingService(manager as unknown as BrowserManager).captureForAgent({ profileId: 'profile', tabId: 'tab' });
    expect(snapshot?.accessibilityTree).toHaveLength(256); expect(snapshot?.partialReason).toContain('bounded-ax-tree');
  });
  it('retains only the AX fields consumed by read-only evidence before sanitization', async () => {
    const raw = structureSnapshot();
    (raw.accessibilityTree![0] as any).childIds = Array.from({ length: 40000 }, (_, index) => String(index));
    (raw.accessibilityTree![0] as any).properties.push({ name: 'value', value: { value: 'UNNECESSARY_PRIVATE_AX_VALUE' } });
    const manager = { evaluateAgent: vi.fn(async () => raw), getCurrentProfileId: () => 'profile', getCurrentTabId: () => 'tab',
      ensureConnection: async () => ({ Accessibility: { getFullAXTree: async () => ({ nodes: raw.accessibilityTree }) } }),
      captureAgentDocument: async () => ({ frameId: 'frame' }), isAgentDocumentCurrent: async () => true };
    const snapshot = await new PageUnderstandingService(manager as unknown as BrowserManager).captureForAgent({ profileId: 'profile', tabId: 'tab' });
    expect(snapshot?.accessibilityTree).toEqual([{ ignored: false, role: { value: 'button' }, name: { value: 'Continue' }, description: { value: '' }, properties: [{ name: 'focused', value: { value: true } }] }]);
    expect(JSON.stringify(snapshot?.accessibilityTree)).not.toContain('UNNECESSARY_PRIVATE_AX_VALUE');
  });
  it('builds a structured snapshot without depending on the URL changing', async () => {
    const evaluate = vi.fn(async () => ({
      url: 'https://app.test/dashboard', title: 'Dashboard', fullText: 'Pedidos recentes',
      contentPartial: false, regions: [{ role: 'main', text: 'Pedidos recentes', confidence: 0.9, signals: [] }],
      contentBlocks: [{ type: 'heading', text: 'Pedidos recentes', regionIndex: 0 }],
      interactiveElements: [{ tag: 'button', text: 'Filtrar', editable: false, disabled: false,
        state: { focused: false, disabled: false, visible: true }, rect: { x: 10, y: 20, width: 80, height: 30 }, signals: [], confidence: 0.9 }],
      viewport: { width: 1000, height: 700, scrollX: 0, scrollY: 0, scrollHeight: 1400 },
    }));
    const service = new PageUnderstandingService({ evaluate } as unknown as BrowserManager);
    const snapshot = await service.capture();
    expect(snapshot?.fullText).toBe('Pedidos recentes');
    expect(snapshot?.contentBlocks[0].regionId).toBe(snapshot?.regions[0].id);
    expect(snapshot?.interactiveElements[0].ref.visualId).toBe(1);
    expect(service.isCurrent(snapshot!.interactiveElements[0].ref)).toBe(true);
    expect(service.toContext(snapshot!)).toContain('Filtrar');
    expect(service.toContext(snapshot!)).not.toContain('ref 1');
    expect(service.toContext(snapshot!)).not.toContain('clickId');
  });

  it('includes semantic intent for post composer controls', async () => {
    const evaluate = vi.fn(async () => ({
      url: 'https://www.linkedin.com/feed/', title: 'Feed | LinkedIn', fullText: 'Start a post',
      contentPartial: false, regions: [], contentBlocks: [],
      interactiveElements: [{ tag: 'button', text: 'Start a post', semanticHint: 'compose-content', editable: false, disabled: false,
        state: { focused: false, disabled: false, visible: true }, rect: { x: 10, y: 20, width: 180, height: 48 }, signals: [], confidence: 0.9 }],
      viewport: { width: 1000, height: 700, scrollX: 0, scrollY: 0, scrollHeight: 1400 },
    }));
    const service = new PageUnderstandingService({ evaluate } as unknown as BrowserManager);
    const snapshot = await service.capture();
    expect(service.toContext(snapshot!)).toContain('intent=compose-content');
    expect(service.toContext(snapshot!)).toContain('Start a post');
  });

  it('invalidates references after a new observation', async () => {
    const evaluate = vi.fn(async () => ({ url: 'https://app.test', title: '', fullText: '', contentPartial: false,
      regions: [], contentBlocks: [], interactiveElements: [{ tag: 'button', text: 'A', editable: false, disabled: false,
        state: { focused: false, disabled: false, visible: true }, rect: { x: 0, y: 0, width: 10, height: 10 }, signals: [], confidence: 0.9 }],
      viewport: { width: 1, height: 1, scrollX: 0, scrollY: 0, scrollHeight: 1 } }));
    const service = new PageUnderstandingService({ evaluate } as unknown as BrowserManager);
    const first = await service.capture();
    await service.capture();
    expect(service.isCurrent(first!.interactiveElements[0].ref)).toBe(false);
  });

  it('includes semantic hints for combobox and datepicker components', async () => {
    const evaluate = vi.fn(async () => ({
      url: 'https://app.travel.com/reserve', title: 'Reserva de Voos', fullText: 'Origem e Data',
      contentPartial: false, regions: [], contentBlocks: [],
      interactiveElements: [
        { tag: 'input', role: 'combobox', text: 'Rio de Janeiro', semanticHint: 'combobox-input', editable: true, disabled: false,
          state: { focused: true, disabled: false, visible: true }, rect: { x: 10, y: 20, width: 180, height: 40 }, signals: [], confidence: 0.9 },
        { tag: 'div', role: 'option', text: 'Rio de Janeiro (GIG)', semanticHint: 'combobox-option', editable: false, disabled: false,
          state: { focused: false, disabled: false, visible: true }, rect: { x: 10, y: 60, width: 180, height: 30 }, signals: [], confidence: 0.9 },
        { tag: 'div', role: 'gridcell', text: '23', semanticHint: 'datepicker-cell', editable: false, disabled: false,
          state: { focused: false, disabled: false, visible: true }, rect: { x: 50, y: 100, width: 30, height: 30 }, signals: [], confidence: 0.9 },
      ],
      viewport: { width: 1000, height: 700, scrollX: 0, scrollY: 0, scrollHeight: 1400 },
    }));
    const service = new PageUnderstandingService({ evaluate } as unknown as BrowserManager);
    const snapshot = await service.capture();
    const context = service.toContext(snapshot!);
    expect(context).toContain('intent=combobox-input');
    expect(context).toContain('intent=combobox-option');
    expect(context).toContain('intent=datepicker-cell');
  });
  it.each(['valid', 'changed-document', 'wrong-profile', 'ax-unavailable'])('captures transient isolated task evidence: %s', async mode => {
    const raw = structureSnapshot();
    const lease = { frameId: 'root-frame', loaderId: 'document', epoch: 1 };
    const getFullAXTree = vi.fn(async () => { if (mode === 'ax-unavailable') throw new Error('CDP unavailable'); return { nodes: raw.accessibilityTree }; });
    const manager = { evaluate: vi.fn(async () => raw), evaluateAgent: vi.fn(async () => raw),
      getCurrentTabId: () => 'tab', getCurrentProfileId: () => mode === 'wrong-profile' ? 'foreign' : 'profile',
      ensureConnection: vi.fn(async () => ({ Accessibility: { getFullAXTree } })),
      captureAgentDocument: vi.fn(async () => lease), isAgentDocumentCurrent: vi.fn(async () => mode !== 'changed-document') };
    const service = new PageUnderstandingService(manager as unknown as BrowserManager);
    const result = await service.captureForAgent({ profileId: 'profile', tabId: 'tab' });
    expect(manager.evaluate).not.toHaveBeenCalled();
    expect(service.getCurrentSnapshot()).toBeUndefined();
    if (mode === 'wrong-profile') { expect(manager.ensureConnection).not.toHaveBeenCalled(); expect(result).toBeNull(); }
    else if (mode === 'changed-document') expect(result).toBeNull();
    else {
      expect(result?.contentBlocks[0].text).toBe('Cobalto threshold: 37.');
      expect(result?.contentPartial).toBe(true);
      expect(getFullAXTree).toHaveBeenCalledWith({ frameId: 'root-frame', depth: 12 });
      if (mode === 'ax-unavailable') expect(result?.accessibilityTree).toBeUndefined();
    }
  });

});

import type { PageUnderstandingSnapshot } from '../../ai/page_snapshot';
export function structureSnapshot(text = 'Cobalto threshold: 37.'): PageUnderstandingSnapshot {
  return { observationId: 'source-observation', generation: 1, capturedAt: 100,
    url: 'https://example.com', title: 'Flights', fullText: text, textChunks: [text], contentPartial: true,
    viewport: { width: 1000, height: 800, scrollX: 0, scrollY: 0, scrollHeight: 800 },
    regions: [{ id: 'main-region', role: 'main', label: 'Details', text, confidence: 1, signals: [{ source: 'html', value: 'main', weight: 1 }] }],
    contentBlocks: [{ id: 'table-block', regionId: 'main-region', type: 'table', text, rect: { x: 0, y: 40, width: 800, height: 120 } }],
    interactiveElements: [{ ref: { observationId: 'source-observation', visualId: 73, fingerprint: { tag: 'div', text: 'Continue', rect: { x: 10, y: 20, width: 80, height: 30 } } },
      regionId: 'main-region', tag: 'div', role: 'button', label: 'Continue', text: 'Continue', editable: false, disabled: false,
      rect: { x: 10, y: 20, width: 80, height: 30 }, state: { focused: false, disabled: false, visible: true }, confidence: 0.7,
      signals: [{ source: 'aria', value: 'role=button', weight: 0.7 }] }],
    accessibilityTree: [{ nodeId: 'private-ax-node', backendDOMNodeId: 73, ignored: false, role: { value: 'button' }, name: { value: 'Continue' }, properties: [{ name: 'focused', value: { value: true } }] }] };
}

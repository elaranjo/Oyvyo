import { describe, expect, it, vi } from 'vitest';
import { PageUnderstandingService } from '../ai/page_understanding_service';
import type { BrowserManager } from '../core/browser_manager';

describe('PageUnderstandingService', () => {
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
});

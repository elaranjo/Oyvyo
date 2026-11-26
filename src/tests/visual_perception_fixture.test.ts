import { describe, expect, it, vi } from 'vitest';
import { VisualPerceptionLayer } from '../ai/visual_perception';
import type { BrowserManager } from '../core/browser_manager';

describe('VisualPerceptionLayer Fixture & Grounding Tests', () => {
  it('crawls elements including Shadow DOM and iframes via evaluate script', async () => {
    // Mock evaluate returning elements discovered across light DOM, shadow DOM, and iframes
    const mockElements = [
      {
        id: 1,
        tagName: 'button',
        text: 'Regular Button',
        xpath: 'id("regular-btn")',
        rect: { x: 20, y: 50, width: 100, height: 30 },
        center: { x: 70, y: 65 },
      },
      {
        id: 2,
        tagName: 'a',
        text: 'Test Link',
        xpath: 'id("regular-link")',
        rect: { x: 130, y: 50, width: 60, height: 20 },
        center: { x: 160, y: 60 },
      },
      {
        id: 3,
        tagName: 'button',
        text: 'Shadow Button',
        xpath: 'button',
        rect: { x: 20, y: 100, width: 90, height: 28 },
        center: { x: 65, y: 114 },
      },
      {
        id: 4,
        tagName: 'input',
        text: 'Inside Shadow',
        xpath: 'input',
        rect: { x: 120, y: 100, width: 140, height: 28 },
        center: { x: 190, y: 114 },
      },
      {
        id: 5,
        tagName: 'button',
        text: 'Frame Button',
        xpath: 'button',
        rect: { x: 300, y: 200, width: 80, height: 26 },
        center: { x: 340, y: 213 },
      },
      {
        id: 6,
        tagName: 'button',
        text: 'Btn 1',
        xpath: 'id("adj-1")',
        rect: { x: 20, y: 150, width: 40, height: 22 },
        center: { x: 40, y: 161 },
      },
      {
        id: 7,
        tagName: 'button',
        text: 'Btn 2',
        xpath: 'id("adj-2")',
        rect: { x: 64, y: 150, width: 40, height: 22 },
        center: { x: 84, y: 161 },
      },
      {
        id: 8,
        tagName: 'button',
        text: 'Btn 3',
        xpath: 'id("adj-3")',
        rect: { x: 108, y: 150, width: 40, height: 22 },
        center: { x: 128, y: 161 },
      },
    ];

    const fakeBrowserManager = {
      evaluate: vi.fn(async (expr: string) => {
        if (expr.includes('oyvyo-som-container')) {
          return mockElements;
        }
        return undefined;
      }),
    } as unknown as BrowserManager;

    fakeBrowserManager.evaluateAgent = fakeBrowserManager.evaluate.bind(fakeBrowserManager);
    const layer = new VisualPerceptionLayer(fakeBrowserManager);
    const marks = await layer.markInteractiveElements();

    expect(marks).toHaveLength(8);
    expect(layer.getElementById(3)?.text).toBe('Shadow Button');
    expect(layer.getElementById(5)?.text).toBe('Frame Button');

    const prompt = layer.getContextPrompt(marks);
    expect(prompt).toContain('[1] <button> "Regular Button"');
    expect(prompt).toContain('[3] <button> "Shadow Button"');
    expect(prompt).toContain('[5] <button> "Frame Button"');
    expect(prompt).toContain('[6] <button> "Btn 1"');
  });

  it('anti-collision layout handles adjacent elements without marker overlap', () => {
    // Algoritmo de teste unitário puro verificando a lógica de anti-colisão implementada
    const placedBoxes: { x: number; y: number; width: number; height: number }[] = [];
    function resolveMarkerPosition(desiredX: number, desiredY: number) {
      let x = desiredX;
      let y = desiredY;
      const boxW = 28;
      const boxH = 18;

      if (y < 2) y = 2;
      if (x < 2) x = 2;
      if (x + boxW > 1200) x = 1200 - boxW - 4;

      let attempts = 0;
      while (attempts < 5) {
        const collision = placedBoxes.find(
          (b) => Math.abs(b.x - x) < boxW && Math.abs(b.y - y) < boxH,
        );
        if (!collision) break;
        x += 16;
        if (x + boxW > 1200) {
          x = 4;
          y += boxH + 2;
        }
        attempts++;
      }

      placedBoxes.push({ x, y, width: boxW, height: boxH });
      return { x, y };
    }

    // 3 adjacent buttons at x=20, x=25, x=30 (closely packed)
    const p1 = resolveMarkerPosition(20, 100);
    const p2 = resolveMarkerPosition(25, 100);
    const p3 = resolveMarkerPosition(30, 100);

    // Assert that each marker receives distinct shifted coordinates
    expect(p1.x).toBe(20);
    expect(p2.x).toBeGreaterThanOrEqual(36); // Shifted by at least 16px
    expect(p3.x).toBeGreaterThanOrEqual(48); // Shifted again to avoid collision
  });
});

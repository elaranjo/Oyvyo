import { describe, it, expect, vi } from 'vitest';
import { CdpInputDispatcher } from '../ai/cdp_input';
import type { AXNodeSnapshot } from '../ai/accessibility_tree';

describe('CdpInputDispatcher', () => {
  it.each([[NaN, 1], [1, Infinity], [-1, 5]])('rejects invalid coordinates %j before any native event', async (x, y) => {
    const client = { Input: { dispatchMouseEvent: vi.fn() } };
    await expect(new CdpInputDispatcher().clickAt(client, x, y)).rejects.toThrow('Invalid CSS point');
    expect(client.Input.dispatchMouseEvent).not.toHaveBeenCalled();
  });

  it('dispatches mouse move, press and release events via CDP Input domain', async () => {
    const mockClient = {
      Input: {
        dispatchMouseEvent: vi.fn().mockResolvedValue({}),
        dispatchKeyEvent: vi.fn().mockResolvedValue({}),
        insertText: vi.fn().mockResolvedValue({}),
      },
    };

    const dispatcher = new CdpInputDispatcher();
    await dispatcher.clickAt(mockClient, 150, 250, { button: 'left', delayMs: 1 });

    expect(mockClient.Input.dispatchMouseEvent).toHaveBeenCalledWith({
      type: 'mouseMoved',
      x: 150,
      y: 250,
    });
    expect(mockClient.Input.dispatchMouseEvent).toHaveBeenCalledWith({
      type: 'mousePressed',
      button: 'left',
      x: 150,
      y: 250,
      clickCount: 1,
    });
    expect(mockClient.Input.dispatchMouseEvent).toHaveBeenCalledWith({
      type: 'mouseReleased',
      button: 'left',
      x: 150,
      y: 250,
      clickCount: 1,
    });
  });

  it('clicks at the center of an AXNodeSnapshot', async () => {
    const mockClient = {
      Input: {
        dispatchMouseEvent: vi.fn().mockResolvedValue({}),
      },
    };

    const node: AXNodeSnapshot = {
      nodeId: 'button-1',
      role: 'button',
      name: 'Entrar',
      isActionable: true,
      bounds: { x: 100, y: 50, width: 200, height: 40 },
    };

    const dispatcher = new CdpInputDispatcher();
    const result = await dispatcher.clickNode(mockClient, node, { delayMs: 0 });

    expect(result.clicked).toBe(true);
    expect(result.x).toBe(200); // 100 + 200/2
    expect(result.y).toBe(70);  // 50 + 40/2
    expect(mockClient.Input.dispatchMouseEvent).toHaveBeenCalledWith({
      type: 'mouseMoved',
      x: 200,
      y: 70,
    });
  });

  it('types text fast using insertText or character by character with delays', async () => {
    const mockClient = {
      Input: {
        insertText: vi.fn().mockResolvedValue({}),
        dispatchKeyEvent: vi.fn().mockResolvedValue({}),
      },
    };

    const dispatcher = new CdpInputDispatcher();

    // Fast batch insertion
    await dispatcher.typeText(mockClient, 'Pesquisa com IA');
    expect(mockClient.Input.insertText).toHaveBeenCalledWith({ text: 'Pesquisa com IA' });

    // Key by key typing with delay
    await dispatcher.typeText(mockClient, 'OK', { delayBetweenKeysMs: 1 });
    expect(mockClient.Input.dispatchKeyEvent).toHaveBeenCalledTimes(4); // 2 keys * (keyDown + keyUp)
  });

  it('presses special keys like Enter and Tab via CDP', async () => {
    const mockClient = {
      Input: {
        dispatchKeyEvent: vi.fn().mockResolvedValue({}),
      },
    };

    const dispatcher = new CdpInputDispatcher();
    await dispatcher.pressKey(mockClient, 'Enter');

    expect(mockClient.Input.dispatchKeyEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'keyDown',
        key: 'Enter',
        windowsVirtualKeyCode: 13,
        text: '\r',
        unmodifiedText: '\r',
      }),
    );
    expect(mockClient.Input.dispatchKeyEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'keyUp',
        key: 'Enter',
        windowsVirtualKeyCode: 13,
      }),
    );
  });
});

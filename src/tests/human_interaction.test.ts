import { describe, expect, it, vi } from 'vitest';
import { HumanInteraction } from '../ai/human_interaction';

interface MockClient {
  Runtime: { evaluate: ReturnType<typeof vi.fn> };
  Input: {
    dispatchMouseEvent: ReturnType<typeof vi.fn>;
    dispatchKeyEvent: ReturnType<typeof vi.fn>;
    insertText: ReturnType<typeof vi.fn>;
  };
}

function makeClient(): MockClient {
  return {
    Runtime: { evaluate: vi.fn().mockResolvedValue({ result: { value: undefined } }) },
    Input: {
      dispatchMouseEvent: vi.fn().mockResolvedValue(undefined),
      dispatchKeyEvent: vi.fn().mockResolvedValue(undefined),
      insertText: vi.fn().mockResolvedValue(undefined),
    },
  };
}

describe('HumanInteraction', () => {
  it('moveMouse dispatches a mouseMoved event at the given coordinates', async () => {
    const client = makeClient();
    const hi = new HumanInteraction({ client: client as never });

    await hi.moveMouse(120, 80);

    expect(client.Input.dispatchMouseEvent).toHaveBeenCalledWith({
      type: 'mouseMoved',
      x: 120,
      y: 80,
    });
  });

  it('moveMouse notifies the pointer callback when provided', async () => {
    const client = makeClient();
    const onPointer = vi.fn();
    const hi = new HumanInteraction({ client: client as never, pointerUpdateCallback: onPointer });

    await hi.moveMouse(10, 20);

    expect(onPointer).toHaveBeenCalledWith({ x: 10, y: 20 });
  });

  it('click with coordinates moves the mouse first, then presses and releases', async () => {
    const client = makeClient();
    const hi = new HumanInteraction({ client: client as never });

    await hi.click(50, 60, 'left');

    expect(client.Input.dispatchMouseEvent).toHaveBeenCalledTimes(3);
    expect(client.Input.dispatchMouseEvent).toHaveBeenNthCalledWith(1, {
      type: 'mouseMoved',
      x: 50,
      y: 60,
    });
    expect(client.Input.dispatchMouseEvent).toHaveBeenNthCalledWith(2, {
      type: 'mousePressed',
      button: 'left',
      x: 50,
      y: 60,
      clickCount: 1,
    });
    expect(client.Input.dispatchMouseEvent).toHaveBeenNthCalledWith(3, {
      type: 'mouseReleased',
      button: 'left',
      x: 50,
      y: 60,
      clickCount: 1,
    });
  });

  it('click without coordinates dispatches press and release only, defaulting to left', async () => {
    const client = makeClient();
    const hi = new HumanInteraction({ client: client as never });

    await hi.click();

    expect(client.Input.dispatchMouseEvent).toHaveBeenCalledTimes(2);
    expect(client.Input.dispatchMouseEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'mouseMoved' }),
    );
    expect(client.Input.dispatchMouseEvent).toHaveBeenNthCalledWith(1, {
      type: 'mousePressed',
      button: 'left',
      x: 0,
      y: 0,
      clickCount: 1,
    });
  });

  it('typeText uses CDP insertText for multi-character text', async () => {
    const client = makeClient();
    const hi = new HumanInteraction({ client: client as never });

    await hi.typeText('ab');

    expect(client.Input.insertText).toHaveBeenCalledWith({ text: 'ab' });
    expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it('typeText keeps key events for a single character', async () => {
    const client = makeClient();
    const hi = new HumanInteraction({ client: client as never });

    await hi.typeText('a');

    expect(client.Input.insertText).not.toHaveBeenCalled();
    expect(client.Input.dispatchKeyEvent).toHaveBeenCalledTimes(2);
    expect(client.Input.dispatchKeyEvent).toHaveBeenNthCalledWith(1, {
      type: 'keyDown',
      text: 'a',
      unmodifiedText: 'a',
      key: 'a',
    });
    expect(client.Input.dispatchKeyEvent).toHaveBeenNthCalledWith(2, {
      type: 'keyUp',
      text: 'a',
      unmodifiedText: 'a',
      key: 'a',
    });
  });

  it('scrollSmooth evaluates a window.scrollBy expression with the offset', async () => {
    const client = makeClient();
    const hi = new HumanInteraction({ client: client as never });

    await hi.scrollSmooth(250);

    expect(client.Runtime.evaluate).toHaveBeenCalledTimes(1);
    const arg = client.Runtime.evaluate.mock.calls[0][0];
    expect(arg).toMatchObject({ awaitPromise: false });
    expect(arg.expression).toContain('window.scrollBy');
    expect(arg.expression).toContain('top: 250');
    expect(arg.expression).toContain("behavior: 'smooth'");
  });

  it('replaceText returns false when there is no active editable element', async () => {
    const client = makeClient();
    client.Runtime.evaluate.mockResolvedValue({
      result: { value: { success: false, length: 0 } },
    });
    const hi = new HumanInteraction({ client: client as never });

    const ok = await hi.replaceText('hello');

    expect(ok).toBe(false);
    expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it('pressEnter emits a navigation key event without text insertion payload', async () => {
    const client = makeClient();
    const hi = new HumanInteraction({ client: client as never });

    await hi.pressEnter();

    expect(client.Input.dispatchKeyEvent).toHaveBeenNthCalledWith(1, {
      type: 'keyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    });
    expect(client.Input.dispatchKeyEvent).toHaveBeenNthCalledWith(2, {
      type: 'keyUp',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    });
  });
});

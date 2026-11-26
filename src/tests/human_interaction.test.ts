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

// Explicit synthetic isolated evaluator for this CDP event unit fixture.
function options(client: MockClient) {
  return { client: client as never, evaluateAgent: async <T,>(expression: string): Promise<T | undefined> =>
    (await (client.Runtime.evaluate as (params: unknown) => Promise<{ result: { value: unknown } }>)({ expression, awaitPromise: true, returnByValue: true })).result.value as T | undefined };
}

describe('HumanInteraction', () => {
  it('moveMouse dispatches a mouseMoved event at the given coordinates', async () => {
    const client = makeClient();
    const hi = new HumanInteraction(options(client));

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
    const hi = new HumanInteraction({ ...options(client), pointerUpdateCallback: onPointer });

    await hi.moveMouse(10, 20);

    expect(onPointer).toHaveBeenCalledWith({ x: 10, y: 20 });
  });

  it('click with coordinates moves the mouse first, then presses and releases', async () => {
    const client = makeClient();
    const hi = new HumanInteraction(options(client));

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
    const hi = new HumanInteraction(options(client));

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
    const hi = new HumanInteraction(options(client));

    await hi.typeText('ab');

    expect(client.Input.insertText).toHaveBeenCalledWith({ text: 'ab' });
    expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it('typeText keeps key events for a single character', async () => {
    const client = makeClient();
    const hi = new HumanInteraction(options(client));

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

  it('scrollSmooth dispatches one atomic offset without browser-owned animation', async () => {
    const client = makeClient();
    const hi = new HumanInteraction(options(client));

    client.Runtime.evaluate.mockResolvedValue({ result: { value: true } });
    await hi.scrollSmooth(250);

    expect(client.Runtime.evaluate).toHaveBeenCalledTimes(1);
    const arg = client.Runtime.evaluate.mock.calls[0][0];
    expect(arg).toMatchObject({ awaitPromise: true });
    expect(arg.expression).toContain('window.scrollBy');
    expect(arg.expression).toContain('top: 250');
    expect(arg.expression).toContain("behavior: 'instant'");
  });

  it('replaceText returns false when there is no active editable element', async () => {
    const client = makeClient();
    client.Runtime.evaluate.mockResolvedValue({
      result: { value: { success: false, length: 0 } },
    });
    const hi = new HumanInteraction(options(client));

    const ok = await hi.replaceText('hello');

    expect(ok).toBe(false);
    expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it('requests by-value editable metadata before replacing text', async () => {
    const client = makeClient();
    client.Runtime.evaluate.mockResolvedValueOnce({ result: { value: { success: true, length: 0, selected: true } } });
    const hi = new HumanInteraction(options(client));
    expect(await hi.replaceText('public input')).toBe(true);
    expect(client.Runtime.evaluate.mock.calls[0][0]).toMatchObject({ returnByValue: true });
    expect(client.Input.insertText).toHaveBeenCalled();
  });

  it('does not guess a deletion strategy when selecting the observed text fails', async () => {
    const client = makeClient();
    client.Runtime.evaluate.mockResolvedValue({ result: { value: { success: true, length: 8, selected: false } } });
    const hi = new HumanInteraction(options(client));
    expect(await hi.replaceText('replacement')).toBe(false);
    expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
    expect(client.Input.insertText).not.toHaveBeenCalled();
  });

  it('does not type or clear selection when editable-state evaluation is missing', async () => {
    const client = makeClient();
    const hi = new HumanInteraction(options(client));
    expect(await hi.replaceText('private input')).toBe(false);
    expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
    expect(client.Input.insertText).not.toHaveBeenCalled();
  });

  it('does not fall back to main-world evaluation when the isolated evaluator is absent', async () => {
    const client = makeClient();
    const hi = new HumanInteraction({ client: client as never });
    expect(await hi.replaceText('private input')).toBe(false);
    expect(await hi.selectOption('two')).toBe(false);
    await expect(hi.scrollSmooth(50)).rejects.toThrow('Isolated scroll context unavailable');
    expect(client.Runtime.evaluate).not.toHaveBeenCalled();
    expect(client.Input.insertText).not.toHaveBeenCalled();
    expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it.each([{ success: true, length: -1, selected: true }, { success: true, length: 0, selected: 'yes' }, { success: 'yes', length: 0, selected: true }])('rejects malformed editable-state evidence %j', async evidence => {
    const client = makeClient();
    const evaluateAgent = vi.fn(async () => evidence);
    const hi = new HumanInteraction({ client: client as never, evaluateAgent: evaluateAgent as any });
    expect(await hi.replaceText('private input')).toBe(false);
    expect(client.Runtime.evaluate).not.toHaveBeenCalled();
    expect(client.Input.insertText).not.toHaveBeenCalled();
    expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it('does not insert into a replacement CDP client after selecting text', async () => {
    const first = makeClient(), next = makeClient(); let current = first;
    const hi = new HumanInteraction({ getClient: () => current as never, evaluateAgent: async <T,>() => {
      current = next; return { success: true, length: 5, selected: true } as T;
    } });
    expect(await hi.replaceText('private input')).toBe(false);
    expect(first.Input.dispatchKeyEvent).not.toHaveBeenCalled();
    expect(next.Input.insertText).not.toHaveBeenCalled();
  });

  it('uses the isolated evaluator for a select command and requires a boolean result', async () => {
    const client = makeClient();
    const evaluateAgent = vi.fn().mockResolvedValueOnce('true').mockResolvedValueOnce(true);
    const hi = new HumanInteraction({ client: client as never, evaluateAgent });
    expect(await hi.selectOption('two')).toBe(false);
    expect(await hi.selectOption('two')).toBe(true);
    expect(evaluateAgent).toHaveBeenCalledWith(expect.stringContaining('select.selectedIndex = option.index'));
    expect(client.Runtime.evaluate).not.toHaveBeenCalled();
  });

  it('pressEnter includes native carriage-return semantics for browser default actions', async () => {
    const client = makeClient();
    const hi = new HumanInteraction(options(client));

    await hi.pressEnter();

    expect(client.Input.dispatchKeyEvent).toHaveBeenNthCalledWith(1, {
      type: 'keyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
      text: '\r',
      unmodifiedText: '\r',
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

describe('bound text input guards', () => {
  it.each(['selection', 'after-delete'])('never redirects replacement on guard failure at %s', async phase => {
    const client = makeClient();
    client.Runtime.evaluate.mockResolvedValue({ result: { value: { success: true, length: 8, selected: true } } });
    const hi = new HumanInteraction(options(client));
    let preparations = 0;
    const beforeInput = vi.fn(async (step: string) => {
      if (step === 'prepare') preparations++;
      if (phase === 'selection' && preparations === 2 || phase === 'after-delete' && step === 'write') throw new Error('Bound target lost');
    });
    await expect(hi.replaceText('PRIVATE_INSERT_CANARY', { beforeInput })).rejects.toThrow('Bound target lost');
    expect(client.Input.insertText).not.toHaveBeenCalled();
    expect(client.Input.dispatchKeyEvent).toHaveBeenCalledTimes(phase === 'selection' ? 0 : 2);
    if (phase === 'after-delete') expect(client.Input.dispatchKeyEvent.mock.calls.every(([event]) => event.key === 'Backspace')).toBe(true);
  });

  it('checks the original target before selection/deletion and allows only its own value change before insertion', async () => {
    const client = makeClient();
    client.Runtime.evaluate.mockResolvedValue({ result: { value: { success: true, length: 8, selected: true } } });
    const beforeInput = vi.fn<(phase: string) => Promise<void>>(async () => undefined);
    const hi = new HumanInteraction(options(client));
    await expect(hi.replaceText('Public replacement', { beforeInput })).resolves.toBe(true);
    expect(beforeInput.mock.calls).toEqual([['prepare'], ['prepare'], ['write']]);
    expect(client.Input.insertText).toHaveBeenCalledExactlyOnceWith({ text: 'Public replacement' });
    await hi.pressEnter({ beforeInput }); expect(beforeInput.mock.calls.at(-1)).toEqual(['submit']);
  });

  it.each(['type', 'enter'])('rejects an invalid target before %s dispatch', async method => {
    const client = makeClient(), hi = new HumanInteraction(options(client));
    const beforeInput = async () => { throw new Error('Bound target lost'); };
    await expect(method === 'type' ? hi.typeText('Private text', { beforeInput }) : hi.pressEnter({ beforeInput })).rejects.toThrow('Bound target lost');
    expect(client.Input.insertText).not.toHaveBeenCalled(); expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it.each(['replace', 'type', 'enter'])('never dispatches %s to a connection changed during the guard', async method => {
    const original = makeClient(), next = makeClient(); let current = original;
    const hi = new HumanInteraction({ getClient: () => current as never, evaluateAgent: async () => { throw new Error('must not select'); } });
    const beforeInput = async () => { current = next; };
    if (method === 'replace') await expect(hi.replaceText('Private text', { beforeInput })).resolves.toBe(false);
    else await expect(method === 'type' ? hi.typeText('Private text', { beforeInput }) : hi.pressEnter({ beforeInput })).rejects.toThrow('connection changed');
    for (const client of [original, next]) { expect(client.Input.insertText).not.toHaveBeenCalled(); expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled(); }
  });
});

describe('pointer client and last-move guard', () => {
  it.each(['move','guard','pointer-notification'])('refuses press when the client changes during %s', async phase => {
    const original = makeClient(), replacement = makeClient(); let current = original;
    original.Input.dispatchMouseEvent.mockImplementation(async event => { if (phase === 'move' && event.type === 'mouseMoved') current = replacement; });
    const hi = new HumanInteraction({ getClient: () => current as never, pointerUpdateCallback: () => { if (phase === 'pointer-notification') current = replacement; } });
    const beforePress = async () => { if (phase === 'guard') current = replacement; };
    await expect(hi.click(5, 8, 'left', { beforePress })).rejects.toThrow('Pointer input connection changed');
    expect(original.Input.dispatchMouseEvent.mock.calls.map(([event]) => event.type)).toEqual(['mouseMoved']);
    expect(replacement.Input.dispatchMouseEvent).not.toHaveBeenCalled();
  });

  it('checks the target after its final move and never retries a failed guard', async () => {
    const client = makeClient(), hi = new HumanInteraction(options(client));
    const beforePress = vi.fn(async () => {
      expect(client.Input.dispatchMouseEvent.mock.calls.map(([event]) => event.type)).toEqual(['mouseMoved']);
      throw new Error('Target replaced');
    });
    await expect(hi.click(5, 8, 'left', { beforePress })).rejects.toThrow('Target replaced');
    expect(beforePress).toHaveBeenCalledTimes(1);
    expect(client.Input.dispatchMouseEvent).toHaveBeenCalledTimes(1);
  });

  it('sends release only to the captured client if the getter changes after press', async () => {
    const original = makeClient(), replacement = makeClient(); let current = original;
    original.Input.dispatchMouseEvent.mockImplementation(async event => { if (event.type === 'mousePressed') current = replacement; });
    const hi = new HumanInteraction({ getClient: () => current as never });
    await hi.click(5, 8, 'left');
    expect(original.Input.dispatchMouseEvent.mock.calls.map(([event]) => event.type)).toEqual(['mouseMoved','mousePressed','mouseReleased']);
    expect(replacement.Input.dispatchMouseEvent).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { HumanInteraction } from '../ai/human_interaction';
import { ActionAgent } from '../agents/action_agent';

function client() { return { Input: { dispatchKeyEvent: vi.fn(async (event: unknown) => { void event; }) } }; }
const keys = ['Escape', 'Tab', 'Backspace', 'Enter', 'Return'];

describe('Keyboard dispatch scope', () => {
  it.each(keys)('keeps %s release on the captured client after keyDown switches the getter', async key => {
    const original = client(), replacement = client(); let current = original;
    original.Input.dispatchKeyEvent.mockImplementation(async () => { current = replacement; });
    const human = new HumanInteraction({ getClient: () => current as never });
    await human.pressKey(key);
    expect(original.Input.dispatchKeyEvent).toHaveBeenCalledTimes(2);
    expect(original.Input.dispatchKeyEvent.mock.calls[1][0]).toMatchObject({ type: 'keyUp' });
    expect(replacement.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it.each(keys)('refuses %s when the client changes while its late guard awaits', async key => {
    const original = client(), replacement = client(); let current = original;
    const human = new HumanInteraction({ getClient: () => current as never });
    await expect(human.pressKey(key, 0, { beforeKeyDown: async () => { current = replacement; } })).rejects.toThrow('input connection changed');
    expect(original.Input.dispatchKeyEvent).not.toHaveBeenCalled();
    expect(replacement.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it.each(keys)('dispatches neither event for %s after its late guard rejects', async key => {
    const original = client(); const human = new HumanInteraction({ client: original as never });
    await expect(human.pressKey(key, 0, { beforeKeyDown: async () => { throw new Error('Scope expired'); } })).rejects.toThrow('Scope expired');
    expect(original.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it('preserves the explicit modifier payload on the guarded Enter path', async () => {
    const original = client(); const guard = vi.fn(async () => {});
    const human = new HumanInteraction({ client: original as never });
    await human.pressKey('Enter', 2, { beforeKeyDown: guard });
    expect(guard).toHaveBeenCalledTimes(1);
    expect(original.Input.dispatchKeyEvent.mock.calls[0][0]).toMatchObject({ type: 'rawKeyDown', key: 'Enter', modifiers: 2 });
  });

  function hostFixture(observed: boolean) {
    const original = client(); const human = new HumanInteraction({ client: original as never });
    const mark = { id: 4, observationId: 'current', interactionContext: { active: true } };
    const perception = { getAllElements: () => [mark], isElementCurrent: vi.fn(async () => true),
      readLiveInteractionContext: vi.fn(async () => ({ active: true })) };
    const document = {};
    const browser = { ensureConnection: async () => original, getClient: () => original,
      captureAgentDocument: vi.fn(async () => document), isAgentDocumentCurrent: vi.fn(async () => true) };
    const agent = new ActionAgent({ aiControl: { getMode: () => 'AI' } as never, humanInteraction: human,
      browserManager: browser as never, visualPerception: perception as never });
    return { original, human, perception, browser, agent, command: { type: 'keyPress' as const, data: { key: 'Enter' }, ...(observed ? { targetObservation: 'current' } : {}) } };
  }

  it.each([true, false])('refuses late document invalidation with observed=%s', async observed => {
    const f = hostFixture(observed); const press = f.human.pressKey.bind(f.human);
    vi.spyOn(f.human, 'pressKey').mockImplementation(async (key, modifiers, options) => {
      f.browser.isAgentDocumentCurrent.mockResolvedValue(false); await press(key, modifiers, options);
    });
    await expect(f.agent.execute(f.command)).rejects.toThrow('document or scope changed');
    expect(f.original.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it.each(['focus', 'target'])('refuses a late change in observed %s', async mutation => {
    const f = hostFixture(true); const press = f.human.pressKey.bind(f.human);
    vi.spyOn(f.human, 'pressKey').mockImplementation(async (key, modifiers, options) => {
      if (mutation === 'focus') f.perception.readLiveInteractionContext.mockResolvedValue({ active: false });
      else f.perception.isElementCurrent.mockResolvedValue(false);
      await press(key, modifiers, options);
    });
    await expect(f.agent.execute(f.command)).rejects.toThrow('observation or focus expired');
    expect(f.original.Input.dispatchKeyEvent).not.toHaveBeenCalled();
    expect(f.browser.captureAgentDocument).toHaveBeenCalledTimes(1);
  });

  it('requires a verifier for an observed keyboard target', async () => {
    const f = hostFixture(true); (f.perception as { isElementCurrent?: unknown }).isElementCurrent = undefined;
    await expect(f.agent.execute(f.command)).rejects.toThrow('observation or focus expired');
    expect(f.original.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });

  it('admits an unchanged observed scope and checks it again before native input', async () => {
    const f = hostFixture(true); await f.agent.execute(f.command);
    expect(f.browser.isAgentDocumentCurrent).toHaveBeenCalledTimes(4);
    expect(f.perception.readLiveInteractionContext).toHaveBeenCalledTimes(2);
    expect(f.perception.isElementCurrent).toHaveBeenCalledWith(4, 'click', 'current');
    expect(f.original.Input.dispatchKeyEvent).toHaveBeenCalledTimes(2);
  });

  it('rejects a scope change during the awaited focus check even with the same client', async () => {
    const f = hostFixture(true);
    f.perception.readLiveInteractionContext.mockImplementation(async () => {
      f.browser.isAgentDocumentCurrent.mockResolvedValue(false);
      return { active: true };
    });
    await expect(f.agent.execute(f.command)).rejects.toThrow('document or scope changed');
    expect(f.original.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });
});

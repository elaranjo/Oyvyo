import { describe, expect, it, vi } from 'vitest';
import { ActionAgent } from '../agents/action_agent';
import { HumanInteraction } from '../ai/human_interaction';
import { VisualPerceptionLayer } from '../ai/visual_perception';

function hostFixture() {
  const client = { Input: { dispatchMouseEvent: vi.fn(async () => {}), dispatchKeyEvent: vi.fn(async () => {}), insertText: vi.fn(async () => {}) } };
  const human = new HumanInteraction({ client: client as never });
  vi.spyOn(human, 'click').mockResolvedValue();
  const mark = { id: 4, observationId: 'current', tagName: 'INPUT', editable: true, center: { x: 50, y: 60 } };
  const perception = { getElementById: () => mark, isElementCurrent: vi.fn(async () => true), isTextTargetFocused: vi.fn(async (id: number, observation: string, after: boolean) => { void id; void observation; void after; return true; }) };
  const document = {};
  const browser = { evaluateAgent: vi.fn(async () => 0), ensureConnection: async () => client, getClient: () => client, captureAgentDocument: vi.fn(async () => document),
    evaluateInAgentDocument: vi.fn(async () => ({ success: true, length: 3, selected: true })) };
  const agent = new ActionAgent({ aiControl: { getMode: () => 'AI' } as never, humanInteraction: human,
    browserManager: browser as never, visualPerception: perception as never });
  return { client, human, mark, perception, browser, agent };
}

describe('Observed text receiver', () => {
  it.each(['type', 'replaceText'] as const)('refuses %s after focus goes to another editable receiver', async type => {
    const f = hostFixture(); f.perception.isTextTargetFocused.mockResolvedValue(false);
    await expect(f.agent.execute({ type, data: { id: 4, text: 'PRIVATE_TEXT_CANARY' }, targetObservation: 'current' })).rejects.toThrow('Observed text target lost focus');
    expect(f.client.Input.insertText).not.toHaveBeenCalled(); expect(f.client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });
  it('stops after its own deletion when the observed target loses focus before write', async () => {
    const f = hostFixture(); f.perception.isTextTargetFocused.mockImplementation(async (_id, _observation, after) => !after);
    await expect(f.agent.execute({ type: 'replaceText', data: { id: 4, text: 'PRIVATE_TEXT_CANARY' } })).rejects.toThrow('Observed text target lost focus');
    expect(f.client.Input.dispatchKeyEvent).toHaveBeenCalledTimes(2);
    expect(f.client.Input.insertText).not.toHaveBeenCalled();
    expect(f.perception.isTextTargetFocused).toHaveBeenLastCalledWith(4, 'current', true, expect.any(Function));
  });
  it('refuses submit after an insertion redirects focus without undoing the partial input', async () => {
    const f = hostFixture(); f.client.Input.insertText.mockImplementation(async () => { f.perception.isTextTargetFocused.mockResolvedValue(false); });
    await expect(f.agent.execute({ type: 'type', data: { id: 4, text: 'PRIVATE_TEXT_CANARY', submit: true } })).rejects.toThrow('Observed text target lost focus');
    expect(f.client.Input.insertText).toHaveBeenCalledTimes(1);
    expect(f.client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });
  it('uses the ID point even if a different coordinate was supplied', async () => {
    const f = hostFixture(); await f.agent.execute({ type: 'type', data: { id: 4, x: 900, y: 700, text: 'New' } });
    expect(f.client.Input.dispatchMouseEvent).toHaveBeenCalledWith({ type: 'mouseMoved', x: 50, y: 60 });
    expect(f.browser.captureAgentDocument).toHaveBeenCalledTimes(1);
    expect(f.perception.isTextTargetFocused).toHaveBeenLastCalledWith(4, 'current', false, expect.any(Function));
  });
  it('requires a current observed receiver verifier before any click', async () => {
    const f = hostFixture(); (f.perception as { isTextTargetFocused?: unknown }).isTextTargetFocused = undefined;
    await expect(f.agent.execute({ type: 'type', data: { id: 4, text: 'New' } })).rejects.toThrow('Observed text receiver is unavailable');
    expect(f.human.click).not.toHaveBeenCalled();
  });
  it('requires the private document lease before focusing an observed input', async () => {
    const f = hostFixture(); f.browser.captureAgentDocument.mockResolvedValue(undefined as never);
    await expect(f.agent.execute({ type: 'type', data: { id: 4, text: 'New' } })).rejects.toThrow('Observed text document is unavailable');
    expect(f.human.click).not.toHaveBeenCalled();
  });
  it('does not use generic selection if the admitted selection evaluator is unavailable', async () => {
    const generic = vi.fn(), scoped = vi.fn(async () => undefined);
    const client = { Input: { dispatchKeyEvent: vi.fn(), insertText: vi.fn() } };
    const human = new HumanInteraction({ client: client as never, evaluateAgent: generic });
    expect(await human.replaceText('New', { selection: { target: { id: 4, observationId: 'current', point: { x: 5, y: 6 } }, evaluateAgent: scoped } })).toBe(false);
    expect(scoped).toHaveBeenCalledTimes(1); expect(generic).not.toHaveBeenCalled();
    expect(client.Input.insertText).not.toHaveBeenCalled(); expect(client.Input.dispatchKeyEvent).not.toHaveBeenCalled();
  });
  it('rejects invalid selection metadata before querying or selecting', async () => {
    const generic = vi.fn(); const human = new HumanInteraction({ evaluateAgent: generic });
    expect(await human.replaceText('New', { selection: { target: { id: 0, observationId: 'current', point: { x: 5, y: 6 } } } })).toBe(false);
    expect(generic).not.toHaveBeenCalled();
  });

  async function perceptionFixture() {
    const evaluateAgent = vi.fn(async () => [{ id: 4, tagName: 'input', text: '', value: '', xpath: '', rect: { x: 0, y: 0, width: 20, height: 20 }, center: { x: 10, y: 10 } }]);
    const layer = new VisualPerceptionLayer({ evaluateAgent } as never);
    const mark = (await layer.markInteractiveElements())[0];
    return { layer, mark, evaluateAgent };
  }
  it('rejects expired observation without an evaluator call', async () => {
    const f = await perceptionFixture(); const scoped = vi.fn(async () => true);
    expect(await f.layer.isTextTargetFocused(f.mark.id, 'old', false, scoped as never)).toBe(false);
    expect(scoped).not.toHaveBeenCalled();
  });
  it('discards a successful stale focus response after marks are retired', async () => {
    const f = await perceptionFixture(); const scoped = vi.fn(async () => { f.layer.invalidateObservation(); return true; });
    expect(await f.layer.isTextTargetFocused(f.mark.id, f.mark.observationId!, false, scoped as never)).toBe(false);
  });
  it.each([false, true])('uses a scoped boolean focus result, afterOwnMutation=%s', async after => {
    const f = await perceptionFixture(); const scoped = vi.fn().mockResolvedValueOnce('true').mockResolvedValueOnce(true);
    expect(await f.layer.isTextTargetFocused(f.mark.id, f.mark.observationId!, after, scoped)).toBe(false);
    expect(await f.layer.isTextTargetFocused(f.mark.id, f.mark.observationId!, after, scoped)).toBe(true);
  });
});

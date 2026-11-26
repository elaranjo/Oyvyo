import { describe, expect, it, vi } from 'vitest';
import { ActionAgent } from '../agents/action_agent';
import { HumanInteraction } from '../ai/human_interaction';

const target = { id: 4, observationId: 'current', point: { x: 50, y: 60 } };
describe('Select target scope', () => {
  it.each([0, -1, NaN, Infinity])('refuses invalid target id %s before evaluating a mutation', async id => {
    const evaluateAgent = vi.fn(); const human = new HumanInteraction({ evaluateAgent });
    expect(await human.selectOption('two', undefined, { target: { ...target, id } })).toBe(false);
    expect(evaluateAgent).not.toHaveBeenCalled();
  });
  it.each([{ ...target, observationId: '' }, { ...target, point: { x: NaN, y: 10 } }, { ...target, point: { x: 10, y: Infinity } }])('refuses incomplete target metadata before evaluation', async invalid => {
    const evaluateAgent = vi.fn(); const human = new HumanInteraction({ evaluateAgent });
    expect(await human.selectOption('two', undefined, { target: invalid })).toBe(false);
    expect(evaluateAgent).not.toHaveBeenCalled();
  });
  it('uses the host-provided scoped evaluator once and never falls back to the generic evaluator', async () => {
    const generic = vi.fn(), scoped = vi.fn(async (expression: string) => { void expression; return undefined; });
    const human = new HumanInteraction({ evaluateAgent: generic });
    expect(await human.selectOption('two', undefined, { target, evaluateAgent: scoped })).toBe(false);
    expect(generic).not.toHaveBeenCalled(); expect(scoped).toHaveBeenCalledTimes(1);
    expect(scoped.mock.calls[0][0]).toContain('target.el !== select');
  });
  it('requires a boolean operational result from the scoped evaluation', async () => {
    const scoped = vi.fn().mockResolvedValueOnce('true').mockResolvedValueOnce(true);
    const human = new HumanInteraction({});
    expect(await human.selectOption('two', undefined, { target, evaluateAgent: scoped })).toBe(false);
    expect(await human.selectOption('two', undefined, { target, evaluateAgent: scoped })).toBe(true);
  });

  function fixture() {
    const client = {}, document = {};
    const mark = { id: 4, observationId: 'current', tagName: 'SELECT', center: { x: 50, y: 60 } };
    const human = { click: vi.fn(async () => {}), selectOption: vi.fn(async () => true) };
    const browser = { ensureConnection: vi.fn(async () => client), getClient: () => client,
      captureAgentDocument: vi.fn(async () => document), evaluateInAgentDocument: vi.fn(async () => true) };
    const perception = { getElementById: () => mark, isElementCurrent: vi.fn(async () => true) };
    const agent = new ActionAgent({ aiControl: { getMode: () => 'AI' } as never, humanInteraction: human as never,
      browserManager: browser as never, visualPerception: perception as never });
    return { agent, mark, human, browser, client, document };
  }
  it('carries the original mark, top-level point and private lease across the focus click', async () => {
    const f = fixture(); await f.agent.execute({ type: 'selectOption', data: { id: 4, value: 'two' }, targetObservation: 'current' });
    expect(f.human.selectOption).toHaveBeenCalledWith('two', undefined, expect.objectContaining({ target }));
    const options = f.human.selectOption.mock.calls[0] as unknown as [string, undefined, { evaluateAgent: (expression: string) => Promise<unknown> }];
    expect(await options[2].evaluateAgent('scoped expression')).toBe(true);
    expect(f.browser.evaluateInAgentDocument).toHaveBeenCalledWith(f.client, f.document, 'scoped expression');
    expect(f.browser.captureAgentDocument).toHaveBeenCalledTimes(1);
  });
  it('requires an observation for a numeric select target', async () => {
    const f = fixture(); (f.mark as { observationId?: string }).observationId = undefined;
    await expect(f.agent.execute({ type: 'selectOption', data: { id: 4, value: 'two' } })).rejects.toThrow('Select observation is unavailable');
    expect(f.human.click).not.toHaveBeenCalled(); expect(f.human.selectOption).not.toHaveBeenCalled();
  });
  it('refuses a missing document before clicking the select', async () => {
    const f = fixture(); f.browser.captureAgentDocument.mockResolvedValue(undefined as never);
    await expect(f.agent.execute({ type: 'selectOption', data: { id: 4, value: 'two' } })).rejects.toThrow('Select document is unavailable');
    expect(f.human.click).not.toHaveBeenCalled(); expect(f.human.selectOption).not.toHaveBeenCalled();
  });
});

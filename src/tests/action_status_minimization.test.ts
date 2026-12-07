import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActionQueue, type ActionQueueSnapshot } from '../agents/action_queue';
import { ActionAgent, type ActionCommand, type ActionAgentStatusPayload } from '../agents/action_agent';
import { DEFAULT_EMBEDDED_MODELS, EmbeddedModels } from '../ai/embedded_models';
import { VisualPerceptionLayer } from '../ai/visual_perception';

const marker = 'PRIVATE-CANARY-status-7f82';
const commands: ActionCommand[] = [
  { type: 'type', data: { text: marker, name: marker, axNodeId: marker }, targetObservation: marker },
  { type: 'navigate', data: { url: `https://example.test/?secret=${marker}` } },
  { type: 'selectOption', data: { value: marker } },
  { type: 'keyPress', data: { key: marker } },
  { type: 'inspectScreen', data: { query: marker } },
  { type: 'macroAction', data: { name: marker, actions: [{ type: 'type', data: { text: marker } }] } },
  { type: 'nativeTool', data: { tool: 'find', query: marker } as never },
];
afterEach(() => vi.restoreAllMocks());

function agentFixture(status: ActionAgentStatusPayload[]) {
  const human = { pressKey: vi.fn(async () => {}), selectOption: vi.fn(async () => true) };
  const agent = new ActionAgent({ aiControl: { getMode: () => 'AI' } as never,
    humanInteraction: human as never, statusPublisher: payload => status.push(payload) });
  return { agent, human };
}

describe('Action diagnostic boundaries', () => {
  it.each(commands)('keeps $type payload private in running, pending and completed snapshots', async command => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const calls: ActionCommand[] = [];
    const queue = new ActionQueue(async original => { calls.push(original); await gate; });
    const observed: ActionQueueSnapshot[] = [];
    queue.onSnapshot(snapshot => observed.push(snapshot));
    const running = queue.enqueue(command);
    const pending = queue.enqueue(command);
    expect(queue.snapshot().current?.command).toEqual({ type: command.type });
    expect(queue.snapshot().pending).toHaveLength(1);
    expect(JSON.stringify(observed)).not.toContain(marker);
    // Observers cannot change the executable command through status objects.
    (queue.snapshot().current!.command as { type: string }).type = marker;
    release(); await running; await pending;
    expect(calls).toEqual([command, command]);
    expect(calls.every(value => value === command)).toBe(true);
    expect(queue.snapshot().completed.map(value => value.command)).toEqual([{ type: command.type }, { type: command.type }]);
    expect(JSON.stringify([...observed, queue.snapshot()])).not.toContain(marker);
    queue.snapshot().completed[0].command.type = 'unknown';
    expect(queue.snapshot().completed[0].command.type).toBe(command.type);
  });

  it.each([new Error(`timeout ${marker}`), `timeout ${marker}`, { secret: marker }])('classifies failure in history without changing runner rejection', async failure => {
    const queue = new ActionQueue(async () => { throw failure; });
    const observed: ActionQueueSnapshot[] = [];
    queue.onSnapshot(snapshot => observed.push(snapshot));
    await expect(queue.enqueue(commands[0])).rejects.toBe(failure);
    expect(JSON.stringify(observed)).not.toContain(marker);
    expect(queue.snapshot().completed[0].error).toBe(typeof failure === 'object' && !(failure instanceof Error) ? 'operation_failed' : 'timeout');
  });

  it('does not reflect an unknown command type or nested fields in queue diagnostics', async () => {
    const command = { type: marker, secret: marker, data: { text: marker } } as unknown as ActionCommand;
    const queue = new ActionQueue(async () => {});
    await queue.enqueue(command);
    expect(queue.snapshot().completed[0].command).toEqual({ type: 'unknown' });
    expect(JSON.stringify(queue.snapshot())).not.toContain(marker);
  });

  it('publishes only action kinds while passing values to actual input consumers', async () => {
    const statuses: ActionAgentStatusPayload[] = [];
    const { agent, human } = agentFixture(statuses);
    for (const command of commands.filter(value => ['selectOption', 'keyPress', 'inspectScreen', 'macroAction'].includes(value.type))) {
      const executable = command.type === 'macroAction' ? { ...command, data: { ...command.data, actions: [{ type: 'keyPress', data: { key: marker } }] } } as ActionCommand : command;
      await agent.execute(executable);
      expect(statuses.at(-1)?.lastAction).toBe(command.type);
    }
    expect(human.pressKey).toHaveBeenCalledWith(marker, 0);
    expect(human.selectOption).toHaveBeenCalledWith(marker);
    expect(JSON.stringify(statuses)).not.toContain(marker);
  });

  it('does not print refused text or malformed commands and rejects before input', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const statuses: ActionAgentStatusPayload[] = [];
    const { agent, human } = agentFixture(statuses);
    await expect(agent.interpret(marker)).resolves.toBeNull();
    await expect(agent.execute({ type: marker, data: { text: marker } } as unknown as ActionCommand)).rejects.toThrow('Unsupported action command');
    expect(human.pressKey).not.toHaveBeenCalled();
    expect(JSON.stringify([statuses, warn.mock.calls])).not.toContain(marker);
    expect(statuses.at(-1)?.queue?.completed[0].status).toBe('failed');
  });

  it('passes inspection query/image to inference without printing either', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const models = new EmbeddedModels({});
    const analyze = vi.spyOn(models, 'analyzeImage').mockResolvedValue({ response: '[]' } as never);
    await models.inspectScreen(`data:image/png;base64,${marker}`, marker, { width: 100, height: 100 });
    expect(analyze.mock.calls[0][0]).toContain(marker);
    expect(analyze.mock.calls[0][1]).toContain(marker);
    expect(JSON.stringify(log.mock.calls)).not.toContain(marker);
  });

  it.each(['exception', 'status'] as const)('sanitizes download %s in console, callback and progress cache', async source => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onDownloadProgress = vi.fn();
    const models = new EmbeddedModels({ onDownloadProgress, getSidecar: () => ({ status: { state: 'ready' },
      startModelDownload: async () => { if (source === 'exception') throw new Error(`401 ${marker}`); },
      getModelDownloadStatus: async () => ({ status: 'error', received: 0, total: 0, error: `401 ${marker}` }),
    } as never) });
    await expect(models.downloadModel(DEFAULT_EMBEDDED_MODELS['qwen2.5-0.5b'])).resolves.toBe(false);
    const progress = models.getLastProgress('qwen2.5-0.5b');
    expect(progress?.status).toBe('error');
    expect(progress?.error).toContain('authentication_failed');
    expect(JSON.stringify([progress, onDownloadProgress.mock.calls, error.mock.calls])).not.toContain(marker);
  });

  it('classifies initialization failures without reflecting their text or stack', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const models = new EmbeddedModels({ getSidecar: () => ({ status: { state: 'ready' },
      getModelDownloadStatus: async () => { throw new Error(`timeout ${marker}`); },
    } as never) });
    await expect(models.initialize()).resolves.toBe(false);
    expect(error).toHaveBeenCalledWith('[EmbeddedModels] Falha ao inicializar modelos:', { code: 'timeout', name: 'Error' });
    expect(JSON.stringify(error.mock.calls)).not.toContain(marker);
  });

  it.each(['mark', 'cursor', 'loading', 'dismissal'])('does not reflect page/CDP errors from %s', async operation => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const perception = new VisualPerceptionLayer({ evaluateAgent: async () => { throw new Error(`timeout ${marker}`); } } as never);
    if (operation === 'mark') await perception.markInteractiveElements();
    else if (operation === 'cursor') await perception.updateVirtualCursor(1, 2);
    else if (operation === 'loading') await perception.setCursorLoading(true);
    else await perception.scheduleCursorDismissal();
    const calls = [...error.mock.calls, ...warn.mock.calls];
    if (operation === 'dismissal') expect(calls).toHaveLength(0);
    else {
      expect(calls).toHaveLength(1);
      expect(calls[0][1]).toEqual({ code: 'timeout', name: 'Error' });
    }
    expect(JSON.stringify(calls)).not.toContain(marker);
  });
});

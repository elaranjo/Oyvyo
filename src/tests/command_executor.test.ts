import { describe, expect, it, vi } from 'vitest';
import { executeCommands } from '../agents/command_executor';
import type { ActionCommand } from '../agents/action_agent';
import type { AssistantExecutionDeps } from '../agents/task_contracts';

const tab: ActionCommand = { type: 'keyPress', data: { key: 'Tab' } };
const enter: ActionCommand = { type: 'keyPress', data: { key: 'Enter' } };

function setup() {
  const execute = vi.fn(async (command: ActionCommand) => { void command; });
  const log = vi.fn();
  const deps: AssistantExecutionDeps = { actionAgent: { execute }, log };
  return { execute, log, deps };
}

describe('browser command executor', () => {
  it.each(['already-aborted', 'readiness', 'between-commands'])('honors an aborted owner signal at %s even when the cancellation getter is false', async phase => {
    const { execute, deps } = setup(), controller = new AbortController();
    deps.signal = controller.signal; deps.isCancelled = () => false;
    const evaluate = vi.fn(async () => 'https://example.test');
    const wait = vi.fn(async options => {
      expect(options?.signal).toBe(controller.signal);
      if (phase === 'readiness') controller.abort();
      return false;
    });
    deps.browserManager = { evaluate: evaluate as any, waitForStability: wait };
    if (phase === 'already-aborted') controller.abort();
    if (phase === 'between-commands') execute.mockImplementationOnce(async () => { controller.abort(); });
    await executeCommands([tab, tab], deps, 1);
    expect(execute).toHaveBeenCalledTimes(phase === 'between-commands' ? 1 : 0);
    if (phase === 'already-aborted') { expect(evaluate).not.toHaveBeenCalled(); expect(wait).not.toHaveBeenCalled(); }
  });

  it('dispatches commands serially and returns correlated operational results', async () => {
    const { execute, deps } = setup();
    const events: unknown[] = [];
    deps.progress = event => events.push(event);
    const results = await executeCommands([tab, enter], deps, 3);
    expect(execute.mock.calls.map(([command]) => command)).toEqual([tab, enter]);
    expect(results.map(result => result.toolResult)).toMatchObject([
      { command: tab, attempt: 3, status: 'success' },
      { command: enter, attempt: 3, status: 'success' },
    ]);
    expect(events).toHaveLength(4);
  });

  it('does not dispatch a denied command and reports the policy reason', async () => {
    const { execute, log, deps } = setup();
    deps.authorizeCommand = async () => ({ allowed: false, reason: 'Denied by policy' });
    const results = await executeCommands([enter], deps, 1);
    expect(execute).not.toHaveBeenCalled();
    expect(results[0]).toMatchObject({ result: 'denied', error: expect.stringContaining('[permission_denied]'), toolResult: { status: 'denied' } });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: 'command-denied' }));
  });

  it('does no browser I/O when already cancelled', async () => {
    const { execute, deps } = setup();
    const evaluate = vi.fn();
    deps.isCancelled = () => true;
    deps.browserManager = { evaluate };
    expect(await executeCommands([tab], deps, 1)).toEqual([]);
    expect(execute).not.toHaveBeenCalled();
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('stops between commands without reconnecting after cancellation', async () => {
    const { execute, deps } = setup();
    let cancelled = false;
    const evaluate = vi.fn(async (expression: string) => expression === 'document.readyState' ? 'complete' : 'https://example.test');
    const stopPageStateWatcher = vi.fn(async () => {});
    deps.isCancelled = () => cancelled;
    deps.browserManager = { evaluate: evaluate as any, stopPageStateWatcher };
    let callsAtCancel = 0;
    execute.mockImplementationOnce(async () => { cancelled = true; callsAtCancel = evaluate.mock.calls.length; });
    await executeCommands([tab, enter], deps, 1);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(evaluate).toHaveBeenCalledTimes(callsAtCancel);
    expect(stopPageStateWatcher).not.toHaveBeenCalled();
  });

  it('keeps a failed navigation check distinct from command dispatch', async () => {
    const { deps } = setup();
    deps.navigationTimeoutMs = 0;
    deps.browserManager = {
      evaluate: vi.fn(async (expression: string) => expression === 'document.readyState' ? 'complete' : 'https://example.test/old') as any,
    };
    const results = await executeCommands([{ type: 'navigate', data: { url: 'https://example.test/new' } }], deps, 1);
    expect(results[0]).toMatchObject({ result: 'success', verification: { outcome: 'failed' }, toolResult: { status: 'inconclusive' } });
  });

  it('verifies text against the current field rather than unrelated page text', async () => {
    const { deps } = setup();
    deps.browserManager = {
      evaluate: vi.fn(async (expression: string) => {
        if (expression === 'window.location.href') return 'https://example.test';
        if (expression === 'document.readyState') return 'complete';
        return { nodeCount: 10, activeValue: '', activeText: '', editorText: '', bodyText: 'requested text', bodyTextLength: 14 };
      }) as any,
    };
    const results = await executeCommands([{ type: 'replaceText', data: { text: 'requested text' } }], deps, 1);
    expect(results[0].verification?.outcome).toBe('failed');
    expect(results[0].verification?.detail).not.toContain('requested text');
  });

  it('reports executor exceptions without retrying a possibly applied mutation', async () => {
    const { execute, deps } = setup();
    execute.mockRejectedValueOnce(new Error('Dispatch interrupted'));
    const results = await executeCommands([enter], deps, 1);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(results[0]).toMatchObject({ result: 'error', toolResult: { status: 'failed' } });
  });

  it('does not expose reflected exception text or names in operational feedback, events or logs', async () => {
    const { execute, log, deps } = setup(); const events: unknown[] = [];
    const marker = 'PRIVATE_EXECUTOR_VALUE_123456';
    const error = new Error(`No editable element available: ${marker}`); error.name = marker;
    execute.mockRejectedValueOnce(error); deps.progress = event => events.push(event);
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const results = await executeCommands([enter], deps, 1);
      expect(results[0].error).toContain('[target_not_editable]');
      expect(JSON.stringify([results, events, log.mock.calls, warning.mock.calls])).not.toContain(marker);
      expect(execute).toHaveBeenCalledTimes(1);
    } finally { warning.mockRestore(); }
  });
  it('rejects a stale target immediately before dispatch', async () => {
    const { execute, deps } = setup();
    deps.actionAgent!.visualPerception = { isElementCurrent: async () => false } as any;
    const results = await executeCommands([{ type: 'clickId', data: { id: 5 } }], deps, 1);
    expect(execute).not.toHaveBeenCalled();
    expect(results[0]).toMatchObject({ result: 'error' });
  });
});

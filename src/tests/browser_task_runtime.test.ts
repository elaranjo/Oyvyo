import { describe, it, expect, vi } from 'vitest';
import { runBrowserTask, TASK_OBSERVATION } from '../core/browser_task_runtime';
import { NativeCoreBridge } from '../core/native_core_bridge';
import { evaluatePermission } from '../agents/agent_permissions';
import type { AssistantExecutionDeps } from '../ai/assistant_response';

function setup(actions: Record<string, unknown>[]) {
  let text = 'Hospedagens Passagens';
  const element = { id: 10, text: 'Passagens', tagName: 'A', role: 'link', rect: { x: 1, y: 1, width: 60, height: 20 }, center: { x: 31, y: 11 } };
  const page = () => ({ url: 'https://example.com', title: 'Flights', text, fields: [], width: 1000, height: 800, scrollY: 0, scrollHeight: 800 });
  const runtime = NativeCoreBridge.createNativeRuntime('integration', 10, true)!;
  const execute = vi.fn(async () => { text = 'Busca de voos'; });
  const reasoning = { chat: vi.fn(async () => ({ response: JSON.stringify(actions.shift()) })), generate: vi.fn(), listModels: vi.fn() };
  const deps: AssistantExecutionDeps = { log: vi.fn(), navigationTimeoutMs: 0,
    actionAgent: { execute, interpret: vi.fn(), visualPerception: { markInteractiveElements: async () => [element], getElementById: () => element } as any },
    browserManager: { evaluate: vi.fn(async expression => {
      if (expression === TASK_OBSERVATION) return page();
      if (expression === 'window.location.href') return page().url;
      if (expression === 'document.readyState') return 'complete';
      return { nodeCount: text.length, bodyText: text, bodyTextLength: text.length };
    }) as any },
    authorizeCommand: async (command, context) => ({ allowed: evaluatePermission(command, [], context).decision === 'allow' }),
  };
  return { runtime, execute, reasoning, deps, element };
}
const click = { action: 'click', thought: 'Abrir Passagens', target_id: 10, value: null };
const finish = { action: 'finish', thought: 'Formulário de voos aberto', target_id: null, value: 'Busca de voos' };

describe('native browser task integration', () => {
  it('runs permission → actual native queue/state/memory → executor → new observation', async () => {
    const setupResult = setup([click, finish]);
    const { runtime, reasoning, deps, execute } = setupResult;
    const res = await runBrowserTask({ instruction: 'Abra Passagens', reasoning, deps, createRuntime: () => runtime });
    expect(res.success).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith({ type: 'clickId', data: { id: 10 } });
    expect(runtime.getState().status).toBe('Completed');
    expect(runtime.getState().stepCount).toBe(1); // approval resume is not another step
    expect(runtime.getL1StepCount()).toBe(1);
    expect(JSON.parse(runtime.getHistory())[0].action.target_id).toBe(10);
    expect(reasoning.chat.mock.calls.length).toBe(2);
  });
  it('does not retry a denied action', async () => {
    const { runtime, reasoning, deps, execute } = setup([click, click]);
    deps.authorizeCommand = async () => ({ allowed: false, reason: 'Recusado pelo usuário' });
    const res = await runBrowserTask({ instruction: 'Abra Passagens', reasoning, deps, createRuntime: () => runtime });
    expect(res.success).toBe(false); expect(res.reply).toContain('Recusado');
    expect(execute).not.toHaveBeenCalled(); expect(reasoning.chat).toHaveBeenCalledTimes(1);
    expect(runtime.getState().status).toBe('Failed');
  });
  it('rejects hallucinated IDs in Rust before any browser action', async () => {
    const { runtime, reasoning, deps, execute } = setup(Array(3).fill({ ...click, target_id: 999 }));
    const res = await runBrowserTask({ instruction: 'Abra Passagens', reasoning, deps, createRuntime: () => runtime });
    expect(res.success).toBe(false); expect(execute).not.toHaveBeenCalled();
    expect(res.reply).toContain('Target absent');
  });
  it('fails cloud planning back to the local executor with no cloud per-click calls', async () => {
    const { runtime, reasoning, deps } = setup([click, finish]);
    const planner = { chat: vi.fn(async () => { throw new Error('offline'); }), generate: vi.fn(), listModels: vi.fn() };
    const res = await runBrowserTask({ instruction: 'pesquise e encontre voos', reasoning, planner, deps, createRuntime: () => runtime });
    expect(res.success).toBe(true); expect(planner.chat).toHaveBeenCalledTimes(1);
    expect(reasoning.chat).toHaveBeenCalledTimes(2);
  });
  it('rejects unsupported completion with no page evidence', async () => {
    const { runtime, reasoning, deps, execute } = setup(Array(3).fill(finish));
    const res = await runBrowserTask({ instruction: 'Abra Passagens', reasoning, deps, createRuntime: () => runtime });
    expect(res.success).toBe(false); expect(execute).not.toHaveBeenCalled();
  });
});

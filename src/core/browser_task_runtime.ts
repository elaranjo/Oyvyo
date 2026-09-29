import { createHash } from 'crypto';
import { NativeCoreBridge, type NativeRuntime, type NativeAction } from './native_core_bridge';
import { FastActionLoop } from '../ai/fast_action_loop';
import { VisualGroundingTool } from '../ai/visual_grounding_tool';
import { executeCommands, type AssistantExecutionDeps, type AssistantInteractionResult, type CommandExecutionSummary } from '../ai/assistant_response';
import type { ModelClient } from '../ai/model_client';
import type { ActionCommand } from '../agents/action_agent';
import type { MarkedElement } from '../ai/visual_perception';
import type { PlanStep } from '../ai/assistant_response';

export const TASK_OBSERVATION = `(() => ({url:location.href,title:document.title,
  text:(document.body?.innerText||'').slice(0,16000),
  fields:Array.from(document.querySelectorAll('input,textarea,select')).map(el=>({name:el.name||el.getAttribute('aria-label')||el.placeholder||'',value:el.type==='password'?'[redacted]':el.value})),
  width:innerWidth,height:innerHeight,scrollY,scrollHeight:document.documentElement.scrollHeight}))()`;
interface PageObservation { url: string; title: string; text: string; fields: { name: string; value: string }[]; width: number; height: number; scrollY: number; scrollHeight: number }
export interface BrowserTaskOptions {
  instruction: string;
  reasoning: ModelClient;
  vision?: ModelClient;
  planner?: ModelClient;
  plannerModel?: string;
  deps: AssistantExecutionDeps;
  memoryPath?: string;
  maxSteps?: number;
  createRuntime?: () => NativeRuntime;
}

function signature(page: PageObservation): string { return createHash('sha256').update(JSON.stringify(page)).digest('hex'); }
function commandFor(action: NativeAction): ActionCommand {
  switch (action.actionType) {
    case 'click': return action.targetId ? { type: 'clickId', data: { id: action.targetId } } : { type: 'click', data: { x: action.x, y: action.y } };
    case 'type': return { type: 'replaceText', data: { id: action.targetId, text: action.value! } };
    case 'select': return { type: 'selectOption', data: { id: action.targetId, value: action.value! } };
    case 'scroll': return { type: 'scroll', data: { amount: Number(action.value) } };
    case 'navigate': return { type: 'navigate', data: { url: action.value! } };
    case 'key': return { type: 'keyPress', data: { key: action.value! } };
    case 'back': return { type: 'goBack' };
    default: throw new Error(`Unsupported executable action: ${action.actionType}`);
  }
}

/** Model/CDP I/O adapter. State, action validation/queue and task memory live in Rust. */
export async function runBrowserTask(options: BrowserTaskOptions): Promise<AssistantInteractionResult> {
  const { deps, instruction } = options;
  const execution: CommandExecutionSummary[] = [];
  const plan: PlanStep[] = [];
  let runtime: NativeRuntime | undefined;
  let lastObservation: PageObservation | undefined;
  const result = (success: boolean, reply: string): AssistantInteractionResult => ({
    raw: '', reply, execution, success, mode: success ? 'parsed' : 'aborted',
    parsed: { reply, commands: [], plan, currentStep: plan.filter(s => s.status === 'completed').length, mode: 'execute_plan' },
  });
  const cancelled = () => { if (deps.isCancelled?.()) throw new Error('Interação cancelada pelo usuário.'); };
  try {
    runtime = options.createRuntime?.() ?? NativeCoreBridge.createNativeRuntime(`task-${Date.now()}`, options.maxSteps ?? 40, Boolean(options.planner)) ?? undefined;
    if (!runtime) throw new Error('Core Rust indisponível. Execute npm run build:native e reinicie o navegador.');
    if (options.memoryPath) runtime.openSessionMemory(options.memoryPath);
    runtime.transitionState('Planning');
    deps.log({ event: 'native-task-start', state: runtime.getState(), reasoning: 'qwen2.5-0.5b', planner: options.plannerModel });
    cancelled();
    let route: string = runtime.classifyInstruction(instruction);
    if (deps.decisionGate) {
      const decision = await deps.decisionGate.evaluate({ gate: 'intent-route',
        state: { instruction, plannerAvailable: Boolean(options.planner) },
        questions: { route: { type: 'choice', instructions: 'Route the user goal. Cloud is optional macro planning only; browser actions always use the local executor.',
          options: { DirectLocalAction: 'Concrete browser task: execute locally.', ComplexCloudEscalation: 'Research, comparison or ambiguous multi-criteria goal: make a macro plan.', DirectChat: 'Conversation without browser actions.' } } },
        fallback: route, allowedBranches: ['DirectLocalAction', 'ComplexCloudEscalation', 'DirectChat'],
      });
      route = decision.effectiveBranch;
    }
    cancelled();
    if (route === 'DirectChat') {
      const reply = await options.reasoning.chat({ messages: [{ role: 'user', content: instruction }], model: 'qwen2.5-0.5b' });
      cancelled(); runtime.transitionState('Completed');
      return result(true, reply.response);
    }
    if (!deps.browserManager || !deps.actionAgent?.visualPerception) throw new Error('A aba ativa não está conectada ao executor CDP.');
    let strategy = instruction;
    if (route === 'ComplexCloudEscalation' && options.planner) {
      try {
        const response = await options.planner.chat({ model: options.plannerModel, format: 'json',
          schema: { type: 'object', properties: { steps: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 8 } }, required: ['steps'], additionalProperties: false },
          messages: [{ role: 'user', content: `Create a concise browser plan for this goal: ${instruction}. Return {"steps":["..."]}. No clicks, selectors or invented results. The local executor will observe the live page.` }] });
        const parsed = JSON.parse(response.response.match(/\{[\s\S]*\}/)?.[0] ?? response.response);
        if (!Array.isArray(parsed.steps) || !parsed.steps.length || parsed.steps.length > 8 || parsed.steps.some((s: unknown) => typeof s !== 'string')) throw new Error('Invalid macro plan');
        strategy = `${instruction}\nSuggested plan: ${parsed.steps.join('; ')}`;
        runtime.saveSessionCheckpoint(runtime.getState().taskId, '', 'Plan', strategy);
      } catch (error) { deps.log({ event: 'planner-fallback-local', reason: String(error) }); }
    }
    const loop = new FastActionLoop();
    const vision = new VisualGroundingTool();
    vision.setAgentPanelState(true, options.vision);
    let previousAction = '';
    let previousState = '';
    let repeated = 0;
    let feedback = '';
    let failures = 0;
    for (let step = 0; step < (options.maxSteps ?? 40); step++) {
      cancelled();
      deps.progress?.({ type: 'phase', phase: 'observation', round: step });
      const marks = await deps.actionAgent.visualPerception.markInteractiveElements({ renderMarkers: false });
      const page = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION);
      if (!page?.url) throw new Error('Não foi possível observar a aba ativa.');
      lastObservation = page;
      const state = signature(page);
      const nodes = runtime.processDomNodes(marks.filter(el => !el.disabled).map(el => ({
        targetId: el.id, nodeId: String(el.id), role: el.role ?? el.tagName, name: el.ariaLabel || el.text || el.placeholder || el.name,
        value: el.inputType === 'password' ? '[redacted]' : el.value, isActionable: true,
        boundingBox: { ...el.rect, centerX: el.center.x, centerY: el.center.y },
      })));
      const validIds = new Set(nodes.map(n => n.targetId));
      const controls = marks.filter(el => validIds.has(el.id)).map(el => ({ id: el.id, role: el.role || el.tagName, label: el.ariaLabel || el.text || el.placeholder || el.name, value: el.inputType === 'password' ? '[redacted]' : el.value, editable: el.editable })).slice(0, 120);
      const observation = `URL: ${page.url.startsWith('data:') ? 'data:' : page.url}\nPage text: ${page.text.slice(0, 5000)}\nFields: ${JSON.stringify(page.fields)}\nElements:\n${controls.map(el => `[${el.id}] ${el.role} ${JSON.stringify(el.label)}${el.value ? ` value=${JSON.stringify(el.value)}` : ''}`).join('\n')}`;
      const history = JSON.parse(runtime.getHistory()).slice(-5).map((record: any) => ({ action: record.action.action_type, thought: record.action.thought, value: record.action.value, result: record.result_summary }));
      deps.progress?.({ type: 'phase', phase: 'planning', round: step });
      const decision = await loop.executeStep(options.reasoning, 'qwen2.5-0.5b',
        `${strategy}\nHistory: ${JSON.stringify(history)}\nFeedback: ${feedback}`, observation, 2,
        action => runtime!.pushAction(action));
      cancelled();
      if (!decision.validationSuccess) throw new Error(`O executor local não produziu uma ação válida: ${decision.error}`);
      const action = runtime.popAction();
      if (!action) throw new Error('Fila nativa vazia após validação.');
      deps.log({ event: 'local-action-selected', action, latencyMs: decision.latencyMs });
      if (action.actionType === 'finish') {
        // A model saying "done" is not tool evidence. Require a fresh, literal page quote,
        // and do not complete immediately after an execution error.
        const quote = action.value?.trim();
        const evidence = `${page.text}\n${JSON.stringify(page.fields)}\n${page.url}`;
        if (!quote || quote.length < 3 || !evidence.toLowerCase().includes(quote.toLowerCase()) || failures > 0) {
          feedback = 'Completion rejected: quote actual current page evidence and finish the remaining work. No success was confirmed.';
          if (++failures >= 3) throw new Error('O agente não apresentou evidência de conclusão.');
          continue;
        }
        runtime.transitionState('Completed');
        runtime.saveSessionCheckpoint(runtime.getState().taskId, page.url, page.title, runtime.getHistory());
        deps.progress?.({ type: 'complete', execution, success: true, attempt: step + 1 });
        return result(true, `${action.thought || 'Tarefa concluída.'}\nEvidência na página: ${quote}`);
      }
      const actionSig = JSON.stringify([action.actionType, action.targetId, action.value]);
      repeated = actionSig === previousAction && state === previousState ? repeated + 1 : 0;
      previousAction = actionSig; previousState = state;
      if (repeated >= 2) throw new Error('A mesma ação não produziu progresso após duas tentativas. A tarefa foi interrompida com o estado preservado.');
      if (action.actionType === 'wait') {
        await new Promise(resolve => setTimeout(resolve, 500));
        feedback = 'Waited 500ms. Inspect fresh state.';
        continue;
      }
      // Reject stale targets while the model was thinking; do not execute an old ID.
      const latest = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION);
      if (!latest || signature(latest) !== state) { feedback = 'Page changed during inference. IDs were invalidated; use the new observation.'; continue; }
      if (action.actionType === 'visual_ground') {
        const point = await vision.groundElement({
          Page: { captureScreenshot: async () => ({ data: await deps.browserManager!.captureScreenshot?.() ?? '' }) },
          Runtime: { evaluate: async () => ({ result: { value: { width: page.width, height: page.height } } }) },
        }, action.value!);
        action.actionType = 'click'; action.targetId = undefined; action.x = point.x; action.y = point.y;
        runtime.pushAction(action); runtime.popAction();
      }
      const command = commandFor(action);
      const item: PlanStep = { id: String(plan.length + 1), description: action.thought || action.actionType, action: command.type, status: 'in_progress', successCriteria: 'Resultado observado na página' };
      plan.push(item);
      runtime.transitionState('Executing');
      const executionDeps: AssistantExecutionDeps = { ...deps, authorizeCommand: deps.authorizeCommand ? async (cmd, context) => {
        runtime!.transitionState('WaitingApproval');
        const authorization = await deps.authorizeCommand!(cmd, context);
        if (authorization.allowed) runtime!.transitionState('Executing');
        return authorization;
      } : undefined };
      const summaries = await executeCommands([command], executionDeps, step + 1);
      execution.push(...summaries);
      cancelled();
      const denied = summaries.find(s => s.result === 'denied');
      if (denied) { item.status = 'failed'; throw new Error(denied.error || 'Autorização recusada ou expirada.'); }
      const after = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION);
      if (!after) throw new Error('Sem observação após a ação.');
      const successful = summaries.length === 1 && summaries[0].result === 'success' && summaries[0].verification?.outcome !== 'failed';
      const changed = signature(after) !== state;
      feedback = JSON.stringify({ action: action.actionType, successful, pageChanged: changed,
        detail: summaries[0]?.error || summaries[0]?.verification?.detail || 'Sem evidência adicional' });
      runtime.recordResult(action, feedback, after.url);
      runtime.saveSessionCheckpoint(runtime.getState().taskId, after.url, after.title, feedback);
      deps.log({ event: 'native-task-step', state: runtime.getState(), outcome: feedback });
      item.status = successful ? 'completed' : 'failed';
      failures = successful ? 0 : failures + 1;
      if (failures >= 3) throw new Error('Três ações falharam consecutivamente. Consulte a evidência da última ação.');
      runtime.transitionState('Planning');
    }
    throw new Error('Limite de ações atingido sem evidência de conclusão.');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (runtime) {
      try { runtime.transitionState(`Failed: ${message}`); } catch { /* Preserve terminal native state. */ }
      if (lastObservation) runtime.saveSessionCheckpoint(runtime.getState().taskId, lastObservation.url, lastObservation.title, message);
    }
    deps.log({ event: 'native-task-stopped', reason: message, state: runtime?.getState() });
    return result(false, message);
  } finally {
    void deps.actionAgent?.setCursorLoading?.(false);
    void deps.actionAgent?.scheduleCursorDismissal?.(1000);
  }
}

import { createHash } from "crypto";
import type { AgentActionIntent } from "../agents/action_types";
import { VisualGroundingTool } from "../ai/visual_grounding_tool";
import {
  executeCommands,
  type AssistantExecutionDeps,
  type AssistantInteractionResult,
  type CommandExecutionSummary
} from "../ai/assistant_response";
import type { ModelClient, ModelProvider } from "../ai/model_client";
import type { ActionCommand } from "../agents/action_agent";
import type { PlanStep } from "../ai/assistant_response";
import type {
  RustSidecarClient,
  SidecarActionPlanner,
  SidecarAction,
  SidecarPermissionRule
} from "./rust_sidecar_client";

export const TASK_OBSERVATION = `(() => ({url:location.href,title:document.title,
  text:(document.body?.innerText||'').slice(0,16000),
  fields:Array.from(document.querySelectorAll('input,textarea,select,[role="combobox"]')).map(el=>({
    id:el.id||'', name:el.name||el.getAttribute('aria-label')||el.placeholder||'', placeholder:el.placeholder||'',
    value:el.type==='password'?'[redacted]':String(el.value||''),
    type:el.getAttribute('type')||el.tagName.toLowerCase(),
    role:el.getAttribute('role')||'',
    autocomplete:el.getAttribute('autocomplete')||'',
    ariaAutocomplete:el.getAttribute('aria-autocomplete')||'',
    ariaExpanded:el.getAttribute('aria-expanded')||'',
    readOnly:Boolean(el.readOnly||el.hasAttribute('readonly')),
    active:document.activeElement===el,
    listId:el.getAttribute('list')||el.getAttribute('aria-controls')||''
  })),
  width:innerWidth,height:innerHeight,scrollY,scrollHeight:document.documentElement.scrollHeight}))()`;
interface PageObservation {
  url: string;
  title: string;
  text: string;
  fields: Array<{
    id?: string;
    name: string;
    value: string;
    placeholder?: string;
    type?: string;
    role?: string;
    autocomplete?: string;
    ariaAutocomplete?: string;
    ariaExpanded?: string;
    readOnly?: boolean;
    active?: boolean;
    listId?: string;
  }>;
  width: number;
  height: number;
  scrollY: number;
  scrollHeight: number;
}
export interface BrowserTaskOptions {
  instruction: string;
  browserScope: { profileId: string; tabId: string };
  reasoning: ModelClient;
  vision?: ModelClient;
  planner?: { provider: Exclude<ModelProvider, "embedded">; endpoint?: string };
  plannerModel?: string;
  actionPlannerModel?: string;
  deps: AssistantExecutionDeps;
  maxSteps?: number;
  permissionRules?: SidecarPermissionRule[];
  sidecar?: RustSidecarClient;
}

function signature(page: PageObservation): string {
  return createHash("sha256").update(JSON.stringify(page)).digest("hex");
}
interface PendingAutocomplete {
  fieldId?: string;
  name: string;
  query: string;
  attempts: number;
}
function isAutocompleteControl(
  mark: { role?: string; ariaAutoComplete?: string; ariaHasPopup?: string } | undefined
): boolean {
  return (
    mark?.role?.toLowerCase() === "combobox" ||
    ["list", "both"].includes(mark?.ariaAutoComplete?.toLowerCase() ?? "") ||
    mark?.ariaHasPopup?.toLowerCase() === "listbox"
  );
}
function isAutocompleteOption(mark: { role?: string; semanticHint?: string } | undefined): boolean {
  return mark?.role?.toLowerCase() === "option" || mark?.semanticHint === "combobox-option";
}
function normalized(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
function findPageField(page: PageObservation, pending: PendingAutocomplete) {
  return page.fields.find(
    (field) =>
      (pending.fieldId && field.id === pending.fieldId) ||
      (pending.name && field.name === pending.name) ||
      (pending.name && field.placeholder === pending.name)
  );
}
function commandFor(action: AgentActionIntent): ActionCommand {
  switch (action.actionType) {
    case "click":
      return action.targetId
        ? { type: "clickId", data: { id: action.targetId } }
        : { type: "click", data: { x: action.x, y: action.y } };
    case "type":
      return { type: "replaceText", data: { id: action.targetId, text: action.value! } };
    case "select":
      return { type: "selectOption", data: { id: action.targetId, value: action.value! } };
    case "scroll":
      return { type: "scroll", data: { amount: Number(action.value) } };
    case "navigate":
      return { type: "navigate", data: { url: action.value! } };
    case "key":
      return { type: "keyPress", data: { key: action.value! } };
    case "back":
      return { type: "goBack" };
    default:
      throw new Error(`Unsupported executable action: ${action.actionType}`);
  }
}

/** Model/CDP I/O adapter. State, action validation/queue and task memory live in Rust. */
export async function runBrowserTask(
  options: BrowserTaskOptions
): Promise<AssistantInteractionResult> {
  const { deps, instruction } = options;
  const execution: CommandExecutionSummary[] = [];
  const plan: PlanStep[] = [];
  let sidecarTaskId = `task-${Date.now()}`;
  let observationGeneration = 0;
  let lastGatedObservationSignature = "";
  let pendingAutocomplete: PendingAutocomplete | null = null;
  let pendingBrowserAction: { actionId: string; actionType: string; generation: number } | null =
    null;
  let lastVisualGrounding: { x: number; y: number; previousPageText: string } | null = null;
  const result = (success: boolean, reply: string): AssistantInteractionResult => ({
    raw: "",
    reply,
    execution,
    success,
    mode: success ? "parsed" : "aborted",
    parsed: {
      reply,
      commands: [],
      plan,
      currentStep: plan.filter((s) => s.status === "completed").length,
      mode: "execute_plan"
    }
  });
  const cancelled = () => {
    if (deps.isCancelled?.()) throw new Error("Interação cancelada pelo usuário.");
  };
  try {
    const sidecar = options.sidecar;
    if (
      !sidecar ||
      sidecar.status.state !== "ready" ||
      !sidecar.status.capabilities.includes("agent.action-loop")
    ) {
      throw new Error(
        "O serviço Rust do agente ainda não está pronto. O navegador continua disponível; tente novamente em instantes."
      );
    }
    if (
      options.planner &&
      !sidecar.status.capabilities.includes("providers.action-planning")
    ) {
      throw new Error(
        "O serviço Rust não oferece planejamento de ações com o modelo configurado."
      );
    }
    sidecarTaskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const routeNames: Record<string, string> = {
      direct_local_action: "DirectLocalAction",
      complex_cloud_escalation: "ComplexCloudEscalation",
      direct_chat: "DirectChat"
    };
    let route: string =
      routeNames[await sidecar.classifyInstruction(instruction, Boolean(options.planner))] ??
      "DirectLocalAction";
    cancelled();
    if (deps.decisionGate) {
      const decision = await deps.decisionGate.evaluate({
        gate: "intent-route",
        state: { instruction, plannerAvailable: Boolean(options.planner) },
        questions: {
          route: {
            type: "choice",
            instructions:
              "Route the user goal. Cloud is optional macro planning only; browser actions always use the local executor.",
            options: {
              DirectLocalAction: "Concrete browser task: execute locally.",
              ComplexCloudEscalation:
                "Research, comparison or ambiguous multi-criteria goal: make a macro plan.",
              DirectChat: "Conversation without browser actions."
            }
          }
        },
        fallback: route,
        allowedBranches: ["DirectLocalAction", "ComplexCloudEscalation", "DirectChat"]
      });
      route = decision.effectiveBranch;
    }
    const sidecarRoutes: Record<
      string,
      "direct_local_action" | "complex_cloud_escalation" | "direct_chat"
    > = {
      DirectLocalAction: "direct_local_action",
      ComplexCloudEscalation: "complex_cloud_escalation",
      DirectChat: "direct_chat"
    };
    const maxSteps = options.maxSteps ?? 40;
    const started = await sidecar.startTask(
      sidecarTaskId,
      instruction,
      Boolean(options.planner),
      options.browserScope.profileId,
      options.browserScope.tabId,
      sidecarRoutes[route],
      maxSteps,
      options.permissionRules
    );
    deps.log({
      event: "rust-task-start",
      taskId: sidecarTaskId,
      state: { status: started.state.status, step_count: started.state.step_count },
      actionPlanner: options.planner
        ? `${options.planner.provider}/${options.actionPlannerModel ?? options.plannerModel ?? "unconfigured"}`
        : "qwen2.5-0.5b",
      macroPlanner: options.plannerModel
    });
    cancelled();
    cancelled();
    if (route === "DirectChat") {
      const reply = await options.reasoning.chat({
        messages: [{ role: "user", content: instruction }],
        model: "qwen2.5-0.5b"
      });
      cancelled();
      return result(true, reply.response);
    }
    if (!deps.browserManager || !deps.actionAgent?.visualPerception)
      throw new Error("A aba ativa não está conectada ao executor CDP.");
    let strategy = instruction;
    if (route === "ComplexCloudEscalation" && options.planner) {
      try {
        const response = await sidecar.planWithProvider(
          options.planner.provider,
          options.plannerModel ?? "",
          [
            {
              role: "system",
              content:
                "Create a concise browser macro plan. Return only JSON with a steps array. No clicks, selectors, or invented results. The local executor will observe the live page."
            },
            { role: "user", content: `Goal: ${instruction}` }
          ],
          {
            endpoint: options.planner.endpoint,
            schema: {
              type: "object",
              properties: {
                steps: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 8 }
              },
              required: ["steps"],
              additionalProperties: false
            }
          }
        );
        const parsed = JSON.parse(response.match(/\{[\s\S]*\}/)?.[0] ?? response);
        if (
          !Array.isArray(parsed.steps) ||
          !parsed.steps.length ||
          parsed.steps.length > 8 ||
          parsed.steps.some((s: unknown) => typeof s !== "string")
        )
          throw new Error("Invalid macro plan");
        strategy = `${instruction}\nSuggested plan: ${parsed.steps.join("; ")}`;
        await sidecar.setTaskStrategy(sidecarTaskId, strategy);
      } catch (error) {
        deps.log({
          event: "planner-fallback-local",
          taskId: sidecarTaskId,
          reason: error instanceof Error ? error.name : "unknown"
        });
      }
    }
    const vision = new VisualGroundingTool();
    vision.setAgentPanelState(true, options.vision);
    let feedback = "";
    for (let step = 0; step < maxSteps; step++) {
      cancelled();
      deps.progress?.({ type: "phase", phase: "observation", round: step });
      const marks = await deps.actionAgent.visualPerception.markInteractiveElements({
        renderMarkers: false
      });
      const page = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION);
      if (!page?.url) throw new Error("Não foi possível observar a aba ativa.");
      const state = signature(page);
      const nodes = marks
        .filter((el) => !el.disabled)
        .slice(0, 120)
        .map((el) => ({
          targetId: el.id,
          nodeId: String(el.id),
          role: (el.role ?? el.tagName).slice(0, 32),
          name: (el.ariaLabel || el.text || el.placeholder || el.name || "").slice(0, 120),
          description:
            [
              el.inputType === "password" ? "password" : "",
              el.readOnly ? "readonly" : "",
              el.ariaAutoComplete ? `aria-autocomplete=${el.ariaAutoComplete}` : "",
              el.autocomplete && el.autocomplete !== "off" ? `autocomplete=${el.autocomplete}` : "",
              el.ariaExpanded !== undefined ? `aria-expanded=${el.ariaExpanded}` : "",
              el.ariaHasPopup ? `aria-haspopup=${el.ariaHasPopup}` : "",
              el.semanticHint ? `hint=${el.semanticHint}` : ""
            ]
              .filter(Boolean)
              .join("; ") || undefined,
          value: el.inputType === "password" ? "[redacted]" : el.value?.slice(0, 128),
          isActionable: true,
          boundingBox: { ...el.rect, centerX: el.center.x, centerY: el.center.y }
        }));
      const generation = ++observationGeneration;
      await sidecar.observeTask(sidecarTaskId, {
        ...options.browserScope,
        generation,
        url: page.url,
        title: page.title,
        pageText: `${page.text.slice(0, 5000)}${pendingAutocomplete ? `\n[FORM RECOVERY REQUIRED] Confirm the visible autocomplete suggestion matching ${pendingAutocomplete.query} for field ${pendingAutocomplete.name} before acting on any other field.` : ""}`,
        fields: page.fields.slice(0, 20).map((field) => ({
          ...field,
          name: field.name.slice(0, 32),
          value: field.type?.toLowerCase() === "password" ? "[redacted]" : field.value.slice(0, 64)
        })),
        nodes
      });
      if (deps.decisionGate && state !== lastGatedObservationSignature) {
        lastGatedObservationSignature = state;
        const observationGate = await deps.decisionGate.evaluate({
          gate: "post-observation",
          state: {
            pageOrigin: new URL(page.url).origin,
            pageTitle: page.title.slice(0, 160),
            actionableCount: nodes.length,
            observationGeneration: generation,
            feedbackPresent: Boolean(feedback)
          },
          questions: {
            timing: {
              type: "choice",
              instructions:
                "Should the agent plan from this fresh page state now, or wait briefly for the page to settle?",
              options: {
                continue: "The observed page state is ready for planning.",
                defer: "The page may still be settling; wait and observe it again."
              }
            }
          },
          fallback: "continue",
          allowedBranches: ["continue", "defer"]
        });
        if (observationGate.effectiveBranch === "defer") {
          await new Promise((resolve) => setTimeout(resolve, 250));
          feedback = "Laya deferred planning until a fresh page observation.";
          continue;
        }
      }
      deps.progress?.({ type: "phase", phase: "planning", round: step });
      let decision: Awaited<ReturnType<RustSidecarClient["nextTaskAction"]>>;
      try {
        const actionModel = options.actionPlannerModel ?? options.plannerModel;
        const actionPlanner: SidecarActionPlanner | undefined =
          options.planner && actionModel
            ? {
                ...options.planner,
                model: actionModel
              }
            : undefined;
        decision = await sidecar.nextTaskAction(
          sidecarTaskId,
          options.browserScope,
          actionPlanner
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes("duplicate_spa_activation:")) throw error;

        const recovery = `The previous ${message}. Re-observe the current page and continue the original user task: ${instruction}. Use the current controls; do not repeat that link, tab, or menu click. If the current page already satisfies the requested result, finish with an exact quote from the page.`;
        strategy = `${strategy}\n${recovery}`;
        await sidecar.setTaskStrategy(sidecarTaskId, strategy);
        feedback = recovery;
        deps.log({
          event: "rust-action-replanned-after-duplicate",
          taskId: sidecarTaskId,
          generation,
          reason: "duplicate_spa_activation"
        });
        continue;
      }
      cancelled();
      if (
        decision.profileId !== options.browserScope.profileId ||
        decision.tabId !== options.browserScope.tabId
      ) {
        throw new Error("O sidecar retornou uma ação para outro perfil ou aba.");
      }
      const action = decision.action;
      const targetMark = marks.find((mark) => mark.id === action.targetId);
      if (decision.generation !== generation)
        throw new Error("O sidecar retornou uma ação para uma observação obsoleta.");
      if (
        decision.pageOrigin !== new URL(page.url).origin ||
        !/^[a-f\d]{64}$/i.test(decision.observationFingerprint) ||
        !Number.isSafeInteger(decision.observedAtMs)
      ) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          generation,
          action.actionId,
          "Action provenance did not match the current page observation"
        );
        throw new Error("A proveniência da ação não corresponde à observação atual da página.");
      }
      const attachedTabId = deps.browserManager?.getCurrentTabId?.();
      if (deps.browserManager?.getCurrentTabId && attachedTabId !== options.browserScope.tabId) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          generation,
          action.actionId,
          "Browser tab changed before action execution"
        );
        throw new Error("A aba conectada mudou antes da execução da ação.");
      }
      if (
        action.actionType === "type" &&
        (targetMark?.readOnly || page.fields.some((field) => field.active && field.readOnly))
      ) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          generation,
          action.actionId,
          "Readonly field must be operated through its visible calendar UI"
        );
        await sidecar.setTaskStrategy(
          sidecarTaskId,
          `${strategy}\nThe observed date control is readonly. Do not type into it. Open its visible calendar and select the requested date using the current calendar controls.`
        );
        feedback = "Readonly date fields must be selected through the visible calendar controls.";
        continue;
      }
      let selectedAutocompleteOption: { label: string } | undefined;
      if (pendingAutocomplete) {
        pendingAutocomplete.attempts += 1;
        const suggestionMarks = marks.filter(isAutocompleteOption);
        const selectedLabel = targetMark
          ? (targetMark.ariaLabel || targetMark.text || targetMark.name || "").trim()
          : "";
        const isMatchingSuggestion =
          action.actionType === "click" &&
          isAutocompleteOption(targetMark) &&
          normalized(selectedLabel).includes(normalized(pendingAutocomplete.query));
        if (isMatchingSuggestion && targetMark) {
          selectedAutocompleteOption = { label: selectedLabel };
        } else if (action.actionType !== "wait") {
          const reason = suggestionMarks.length
            ? "Autocomplete is pending; click the matching visible role=option suggestion before moving focus."
            : "Autocomplete is pending; wait for and confirm its suggestion before moving focus.";
          await sidecar.discardTaskAction(sidecarTaskId, generation, action.actionId, reason);
          await sidecar.setTaskStrategy(
            sidecarTaskId,
            `${strategy}\nSTRICT CURRENT FORM CONSTRAINT: keep field ${pendingAutocomplete.name} (query ${pendingAutocomplete.query}) unchanged and select only its visible matching autocomplete option. Do not type in another field, submit, navigate, or finish before confirming the option.`
          );
          feedback = reason;
          if (pendingAutocomplete.attempts >= 8)
            throw new Error(
              `Não foi possível confirmar a sugestão de autocomplete para ${pendingAutocomplete.name}.`
            );
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
      }
      deps.log({
        event: "rust-action-selected",
        taskId: sidecarTaskId,
        generation,
        action: {
          actionId: action.actionId,
          actionType: action.actionType,
          targetId: action.targetId,
          x: action.x,
          y: action.y
        },
        risk: decision.risk,
        permission: decision.permission,
        latencyMs: decision.latencyMs
      });
      if (action.actionType === "finish") {
        // A model saying "done" is not tool evidence. Require a fresh, literal page quote,
        // and do not complete immediately after an execution error.
        const quote = action.value?.trim();
        const evidence = `${page.text}\n${JSON.stringify(page.fields)}\n${page.url}`;
        if (!quote || quote.length < 3 || !evidence.toLowerCase().includes(quote.toLowerCase()))
          throw new Error("O sidecar sinalizou conclusão sem evidência atual suficiente.");
        deps.progress?.({ type: "complete", execution, success: true, attempt: step + 1 });
        return result(
          true,
          `${action.thought || "Tarefa concluída."}\nEvidência na página: ${quote}`
        );
      }
      if (action.actionType === "wait") {
        await new Promise((resolve) => setTimeout(resolve, 500));
        feedback = "Waited 500ms. Inspect fresh state.";
        await sidecar.recordTaskActionResult(
          sidecarTaskId,
          generation,
          action,
          feedback,
          page.url,
          true
        );
        continue;
      }
      // Reject stale targets while the model was thinking; do not execute an old ID.
      const latest = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION);
      if (!latest || signature(latest) !== state) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          generation,
          action.actionId,
          "Page changed during model inference"
        );
        const recovery = await deps.decisionGate?.evaluate({
          gate: "loop-recovery",
          state: {
            reason: "page_changed_during_model_inference",
            actionType: action.actionType,
            observationGeneration: generation
          },
          questions: {
            recovery: {
              type: "choice",
              instructions:
                "The page changed while the agent was planning. Should it observe again or stop the task?",
              options: {
                reobserve: "Discard the old action and plan from the new page state.",
                abort: "Stop because the current action may no longer be safe."
              }
            }
          },
          fallback: "reobserve",
          allowedBranches: ["reobserve", "abort"]
        });
        if (recovery?.effectiveBranch === "abort")
          throw new Error(
            "Laya interrompeu a tarefa porque a página mudou durante o planejamento."
          );
        feedback = "Page changed during inference. IDs were invalidated; use the new observation.";
        continue;
      }
      const usedVisualGrounding = action.actionType === "visual_ground";
      let groundedPoint: { x: number; y: number } | undefined;
      if (usedVisualGrounding) {
        const point = await vision.groundElement(
          {
            Page: {
              captureScreenshot: async () => ({
                data: (await deps.browserManager!.captureScreenshot?.()) ?? ""
              })
            },
            Runtime: {
              evaluate: async ({ expression }) => ({
                result: {
                  value:
                    expression.includes("innerWidth") && expression.includes("innerHeight")
                      ? { width: page.width, height: page.height }
                      : await deps.browserManager!.evaluate(expression)
                }
              })
            }
          },
          action.value!
        );
        action.actionType = "click";
        action.targetId = undefined;
        action.x = point.x;
        action.y = point.y;
        groundedPoint = { x: point.x, y: point.y };
        // Rust validates the original visual-ground request against the current observation.
      }
      if (action.actionType === "click" && action.targetId === undefined && !usedVisualGrounding) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          generation,
          action.actionId,
          "Coordinate clicks require fresh visual grounding"
        );
        feedback =
          "Use a current observed DOM target, or request visual grounding before clicking coordinates.";
        const repeatedGroundedClick =
          lastVisualGrounding &&
          Math.abs(lastVisualGrounding.x - (action.x ?? Number.NaN)) < 1 &&
          Math.abs(lastVisualGrounding.y - (action.y ?? Number.NaN)) < 1;
        const currentText = page.text.trim();
        const newPageEvidence =
          currentText && currentText !== lastVisualGrounding?.previousPageText.trim();
        const groundedResult = lastVisualGrounding && repeatedGroundedClick && newPageEvidence;
        const guidance = groundedResult
          ? `PRIORITY: The visual click at (${lastVisualGrounding!.x}, ${lastVisualGrounding!.y}) has already executed successfully. Do not click it again or reuse its coordinates. User goal: ${instruction}. Current page text: ${JSON.stringify(currentText)}. Decide from the current page evidence. If it confirms the goal, return finish now with an exact quote; otherwise choose a different next action.`
          : "Raw coordinate clicks are not allowed. Use a current observed DOM target or request fresh visual grounding; never repeat previously grounded coordinates.";
        await sidecar.setTaskStrategy(
          sidecarTaskId,
          groundedResult
            ? `${guidance}\nExecution strategy: ${strategy}`
            : `${strategy}\n${guidance}`
        );
        continue;
      }
      if (usedVisualGrounding) {
        const groundedPage = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION);
        if (
          !groundedPage ||
          signature(groundedPage) !== state ||
          (deps.browserManager.getCurrentTabId &&
            deps.browserManager.getCurrentTabId() !== options.browserScope.tabId)
        ) {
          await sidecar.discardTaskAction(
            sidecarTaskId,
            generation,
            action.actionId,
            "Page or tab changed during visual grounding"
          );
          feedback =
            "Visual coordinates were discarded because the page or tab changed during grounding.";
          continue;
        }
        if (
          typeof action.x !== "number" ||
          typeof action.y !== "number" ||
          !Number.isFinite(action.x) ||
          !Number.isFinite(action.y) ||
          action.x < 0 ||
          action.y < 0 ||
          action.x >= page.width ||
          action.y >= page.height
        ) {
          await sidecar.discardTaskAction(
            sidecarTaskId,
            generation,
            action.actionId,
            "Visual grounding returned coordinates outside the current viewport"
          );
          feedback = "Visual coordinates were outside the current viewport and were discarded.";
          continue;
        }
      }
      if (
        deps.decisionGate &&
        !usedVisualGrounding &&
        ["click", "type", "select", "navigate", "key", "back"].includes(action.actionType)
      ) {
        const target = marks.find((mark) => mark.id === action.targetId);
        const precondition = await deps.decisionGate.evaluate({
          gate: "pre-execution",
          state: {
            actionType: action.actionType,
            targetRole: target?.role ?? target?.tagName,
            targetDisabled: Boolean(target?.disabled),
            pageOrigin: new URL(page.url).origin,
            observationGeneration: generation
          },
          questions: {
            readiness: {
              type: "choice",
              instructions: "Is the observed target ready for this action on the current page?",
              options: {
                ready: "The current target and page state still match the requested action.",
                blocked: "The target or page state appears blocked; wait and observe before acting."
              }
            }
          },
          fallback: "ready",
          allowedBranches: ["ready", "blocked"]
        });
        if (precondition.effectiveBranch === "blocked") {
          await sidecar.discardTaskAction(
            sidecarTaskId,
            generation,
            action.actionId,
            "Laya deferred execution until the next page observation"
          );
          feedback = "The live target was not ready; observe again before acting.";
          continue;
        }
      }
      const command = commandFor(action);
      if (decision.permission === "deny")
        throw new Error("O sidecar bloqueou a ação por política.");
      if (decision.permission === "ask") {
        const target = marks.find((mark) => mark.id === action.targetId);
        const context = target
          ? {
              currentUrl: page.url,
              targetElement: {
                tagName: target.tagName,
                inputType: target.inputType,
                role: target.role,
                name: target.name,
                placeholder: target.placeholder,
                ariaLabel: target.ariaLabel,
                text: target.text
              }
            }
          : { currentUrl: page.url };
        const approvalController = new AbortController();
        const approvalPromise = Promise.resolve(
          deps.requestApproval?.(command, context, {
            risk: decision.risk,
            taskId: sidecarTaskId,
            pageGeneration: generation,
            actionId: action.actionId,
            signal: approvalController.signal
          })
        ).then(
          (authorization) => ({ settled: true as const, authorization }),
          () => ({
            settled: true as const,
            authorization: { approved: false, reason: "Falha ao obter autorização." }
          })
        );
        let authorization: { approved: boolean; reason?: string } | undefined;
        let pageChanged = false;
        while (!authorization) {
          if (deps.isCancelled?.()) {
            approvalController.abort("A tarefa foi cancelada pelo usuário.");
            await approvalPromise;
            cancelled();
          }
          cancelled();
          const outcome = await Promise.race([
            approvalPromise,
            new Promise<{ settled: false }>((resolve) =>
              setTimeout(() => resolve({ settled: false }), 100)
            )
          ]);
          if (outcome.settled) {
            authorization = outcome.authorization;
            break;
          }
          let current: PageObservation | undefined;
          try {
            current = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION);
          } catch {
            /* A navigation can temporarily detach the current document; fail closed below. */
          }
          if (!current || signature(current) !== state) {
            pageChanged = true;
            approvalController.abort("A página mudou enquanto a autorização estava pendente.");
            // The permission manager settles synchronously on abort, closing the renderer dialog.
            await approvalPromise;
            break;
          }
        }
        if (!pageChanged) {
          try {
            const current = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION);
            pageChanged = !current || signature(current) !== state;
          } catch {
            pageChanged = true;
          }
        }
        if (pageChanged) {
          await sidecar.discardTaskAction(
            sidecarTaskId,
            generation,
            action.actionId,
            "Page changed while permission was pending"
          );
          feedback =
            "Page changed while permission was pending. The consent was cancelled and the action discarded.";
          continue;
        }
        const approved = authorization?.approved === true;
        await sidecar.resolveTaskActionPermission(
          sidecarTaskId,
          generation,
          action.actionId,
          approved,
          approved
            ? undefined
            : authorization?.reason || "Ação recusada, expirada ou sem interface de consentimento."
        );
        if (!approved) throw new Error(authorization?.reason || "Ação recusada ou expirada.");
      }
      const item: PlanStep = {
        id: String(plan.length + 1),
        description: action.thought || action.actionType,
        action: command.type,
        status: "in_progress",
        successCriteria: "Resultado observado na página"
      };
      plan.push(item);
      const executionDeps: AssistantExecutionDeps = { ...deps, authorizeCommand: undefined };
      pendingBrowserAction = {
        actionId: action.actionId,
        actionType: action.actionType,
        generation
      };
      const summaries = await executeCommands([command], executionDeps, step + 1);
      execution.push(...summaries);
      cancelled();
      const denied = summaries.find((s) => s.result === "denied");
      if (denied) {
        item.status = "failed";
        const failure = denied.error || "Autorização recusada ou expirada.";
        await sidecar.recordTaskActionResult(
          sidecarTaskId,
          generation,
          action as SidecarAction,
          failure,
          page.url,
          false
        );
        pendingBrowserAction = null;
        throw new Error(failure);
      }
      const after = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION);
      if (!after) throw new Error("Sem observação após a ação.");
      const changed = signature(after) !== state;
      const successful =
        summaries.length === 1 &&
        summaries[0].result === "success" &&
        summaries[0].verification?.outcome !== "failed" &&
        (changed || action.actionType === "wait");
      if (pendingAutocomplete && selectedAutocompleteOption && successful) {
        const field = findPageField(after, pendingAutocomplete);
        const value = normalized(field?.value ?? "");
        const query = normalized(pendingAutocomplete.query);
        const option = normalized(selectedAutocompleteOption.label);
        const collapsed = field?.ariaExpanded !== "true";
        const confirmed =
          value &&
          value !== "[redacted]" &&
          collapsed &&
          (value.includes(query) || value.includes(option) || option.includes(value));
        if (!confirmed) {
          await sidecar.recordTaskActionResult(
            sidecarTaskId,
            generation,
            action as SidecarAction,
            "Autocomplete option click did not leave a matching non-empty field value",
            after.url,
            false
          );
          throw new Error(
            `A opção de autocomplete para ${pendingAutocomplete.name} não foi confirmada; o campo ficou vazio ou incompatível.`
          );
        }
        pendingAutocomplete = null;
      } else if (
        action.actionType === "type" &&
        targetMark &&
        isAutocompleteControl(targetMark) &&
        successful
      ) {
        const sourceField = page.fields.find(
          (field) =>
            (targetMark.name && field.name === targetMark.name) ||
            (targetMark.placeholder && field.placeholder === targetMark.placeholder) ||
            (targetMark.ariaLabel && field.name === targetMark.ariaLabel)
        );
        pendingAutocomplete = {
          fieldId: sourceField?.id,
          name:
            sourceField?.name ||
            targetMark.ariaLabel ||
            targetMark.placeholder ||
            targetMark.name ||
            targetMark.text ||
            "campo de autocomplete",
          query: action.value ?? "",
          attempts: 0
        };
      }
      feedback = JSON.stringify({
        action: action.actionType,
        successful,
        pageChanged: changed,
        detail:
          summaries[0]?.error || summaries[0]?.verification?.detail || "Sem evidência adicional"
      });
      if (usedVisualGrounding && groundedPoint && successful && changed) {
        lastVisualGrounding = { ...groundedPoint, previousPageText: page.text };
      }
      const rustState = await sidecar.recordTaskActionResult(
        sidecarTaskId,
        generation,
        action as SidecarAction,
        feedback,
        after.url,
        successful
      );
      pendingBrowserAction = null;
      deps.log({
        event: "rust-task-step",
        taskId: sidecarTaskId,
        state: { status: rustState.status, step_count: rustState.step_count },
        outcome: {
          actionType: action.actionType,
          generation,
          successful,
          pageChanged: changed
        }
      });
      item.status = successful ? "completed" : "failed";
      if (rustState.status === "Failed")
        throw new Error(rustState.error_message || "Três ações falharam consecutivamente.");
    }
    throw new Error("Limite de ações atingido sem evidência de conclusão.");
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);
    const sidecarFailed =
      options.sidecar?.status.state === "error" ||
      /sidecar (?:exited|is not running)|request timed out: agent_action_result/i.test(message);
    if (pendingBrowserAction && sidecarFailed) {
      deps.log({
        event: "rust-action-outcome-uncertain",
        taskId: sidecarTaskId,
        actionId: pendingBrowserAction.actionId,
        actionType: pendingBrowserAction.actionType,
        generation: pendingBrowserAction.generation
      });
      message = `O resultado da ação ${pendingBrowserAction.actionType} é incerto: o comando já foi enviado ao navegador, mas o sidecar caiu antes de confirmar. A ação não será repetida automaticamente. ${message}`;
    }
    if (options.sidecar)
      void options.sidecar.cancelTask(sidecarTaskId, message).catch(() => undefined);
    const finalState = await options.sidecar?.getTaskState(sidecarTaskId).catch(() => null);
    deps.log({
      event: "rust-task-stopped",
      taskId: sidecarTaskId,
      reason: /cancel|abort/i.test(message) ? "cancelled" : "failed",
      state: finalState ? { status: finalState.status, step_count: finalState.step_count } : null
    });
    return result(false, message);
  } finally {
    void deps.actionAgent?.setCursorLoading?.(false);
    void deps.actionAgent?.scheduleCursorDismissal?.(1000);
  }
}

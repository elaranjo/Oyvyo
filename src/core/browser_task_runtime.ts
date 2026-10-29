import { executeCommands } from "../agents/command_executor";
import { createHash } from "crypto";
import type { AgentActionIntent } from "../agents/action_types";
import { VisualGroundingTool } from "../ai/visual_grounding_tool";
import type { MarkedElement } from "../ai/visual_perception";
import type {
  AssistantExecutionDeps,
  AssistantInteractionResult,
  CommandExecutionSummary
} from "../agents/task_contracts";
import type { ModelClient, ModelProvider } from "../ai/model_client";
import type { ActionCommand } from "../agents/action_agent";
import type { PlanStep } from "../agents/task_contracts";
import { validateEffectVerificationLimits } from "./rust_sidecar_client";
import type {
  RustSidecarClient,
  SidecarActionPlanner,
  SidecarAction,
  SidecarTaskDecision,
  SidecarPermissionRule,
  SidecarEffectAssessment,
  SidecarEffectStatus,
  SidecarEffectVerificationLimits,
  SidecarTaskImpact,
  SidecarTaskCompletionAssessment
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
  effectVerificationLimits?: SidecarEffectVerificationLimits;
  deps: AssistantExecutionDeps;
  maxSteps?: number;
  permissionRules?: SidecarPermissionRule[];
  sidecar?: RustSidecarClient;
  resumeTaskId?: string;
  resumeObjective?: string;
  resumeStrategy?: string;
  resumeObjectiveRevision?: number;
  globalActionBudget?: number;
  getHumanInteraction?: () => { sequence: number; lastAt: number; origin: "human" | "unknown" };
  beginAgentAction?: () => () => void;
  takeUserGuidance?: () => string[];
  onTaskStarted?: () => void;
}

function browserScopeIsCurrent(
  browserManager: AssistantExecutionDeps["browserManager"],
  scope: BrowserTaskOptions["browserScope"]
): boolean {
  if (!browserManager) return false;
  if (browserManager.getCurrentTabId && browserManager.getCurrentTabId() !== scope.tabId) return false;
  if (browserManager.getCurrentProfileId && browserManager.getCurrentProfileId() !== scope.profileId) return false;
  return true;
}

function signature(page: PageObservation): string {
  return createHash("sha256").update(JSON.stringify(page)).digest("hex");
}

interface PendingEffectCheck {
  planStep: PlanStep;
  taskId: string;
  actionId: string;
  actionType: string;
  objectiveRevision: number;
  beforeGeneration: number;
  beforeFingerprint: string;
  expectedOutcome: string;
  executionStatus: "succeeded" | "failed" | "unknown";
  before: PageObservation;
  beforeImageBase64?: string;
  beforeImageFingerprint?: string;
  interventionOrigin?: "human" | "unknown";
  stabilizationTimedOut?: boolean;
  assessmentInvalidations?: number;
}

interface ParsedEffectDecision {
  effect: SidecarEffectStatus;
  impact: SidecarTaskImpact;
  evidence: string[];
  uncertainty?: string;
}

interface ParsedCompletionDecision {
  status: "complete" | "pending" | "uncertain";
  completed: boolean;
  quote?: string;
  confidence: number;
  evidence: string[];
  explanation: string;
}

function parseCompletionDecision(raw: string, visualWasRequested: boolean): ParsedCompletionDecision {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("completion assessor returned no JSON object");
  const value = JSON.parse(match[0]) as Record<string, unknown>;
  if (!(["complete", "pending", "uncertain"] as unknown[]).includes(value.status) ||
      typeof value.completed !== "boolean" || typeof value.confidence !== "number" ||
      value.confidence < 0 || value.confidence > 1 ||
      !(typeof value.quote === "string" || value.quote === null) ||
      typeof value.explanation !== "string" || !value.explanation.trim() ||
      !Array.isArray(value.evidence) || value.evidence.some((entry) => !["page_after", "visual_after"].includes(String(entry)))) {
    throw new Error("completion assessor returned fields outside the completion contract");
  }
  const status = value.status as ParsedCompletionDecision["status"];
  if ((status === "complete") !== value.completed) {
    throw new Error("completion assessor returned a status that conflicts with its completed flag");
  }
  const evidence = [...new Set(value.evidence as string[])];
  if (!evidence.includes("page_after") || (visualWasRequested && !evidence.includes("visual_after"))) {
    throw new Error("completion assessment omitted its required current evidence");
  }
  const quote = typeof value.quote === "string" ? value.quote.trim() : undefined;
  if (value.completed && !quote && !evidence.includes("visual_after")) {
    throw new Error("completion claim lacks a current page quote or directly assessed image");
  }
  return {
    status,
    completed: value.completed,
    quote,
    confidence: value.confidence,
    evidence,
    explanation: value.explanation.trim().slice(0, 800)
  };
}

const EFFECT_DECISION_SCHEMA = {
  type: "object",
  properties: {
    effect: { type: "string", enum: ["confirmed", "not_confirmed", "uncertain"] },
    impact: { type: "string", enum: ["nonblocking", "requires_adaptation", "error_or_blocked", "uncertain"] },
    evidence: { type: "array", items: { type: "string", enum: ["before_page", "after_page", "visual_before", "visual_after"] }, minItems: 2 },
    uncertainty: { type: ["string", "null"] }
  },
  required: ["effect", "impact", "evidence", "uncertainty"],
  additionalProperties: false
} as const;

const COMPLETION_DECISION_SCHEMA = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["complete", "pending", "uncertain"] },
    completed: { type: "boolean" },
    quote: { type: ["string", "null"] },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    evidence: { type: "array", items: { type: "string", enum: ["page_after", "visual_after"] }, minItems: 1 },
    explanation: { type: "string", minLength: 1, maxLength: 800 }
  },
  required: ["status", "completed", "quote", "confidence", "evidence", "explanation"],
  additionalProperties: false
} as const;

function parseEffectDecision(raw: string): ParsedEffectDecision {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("effect assessor returned no JSON object");
  const value = JSON.parse(match[0]) as Record<string, unknown>;
  const effect = value.effect;
  const impact = value.impact;
  const evidence = value.evidence;
  if (!(["confirmed", "not_confirmed", "uncertain"] as unknown[]).includes(effect) ||
      !(["nonblocking", "requires_adaptation", "error_or_blocked", "uncertain"] as unknown[]).includes(impact) ||
      !Array.isArray(evidence) || evidence.length === 0 ||
      evidence.some((entry) => !["before_page", "after_page", "visual_before", "visual_after"].includes(String(entry)))) {
    throw new Error("effect assessor returned fields outside the verification contract");
  }
  const uncertainty = typeof value.uncertainty === "string" ? value.uncertainty.trim() : undefined;
  if (effect === "uncertain" && !uncertainty) throw new Error("uncertain effect assessment has no explanation");
  const acceptedEvidence = [...new Set(evidence as string[])];
  if (!acceptedEvidence.includes("before_page") || !acceptedEvidence.includes("after_page")) {
    throw new Error("effect assessment must cite both the starting and current page observations");
  }
  return { effect: effect as SidecarEffectStatus, impact: impact as SidecarTaskImpact, evidence: acceptedEvidence, uncertainty };
}

function compactEffectPage(page: PageObservation): string {
  const fields = page.fields.slice(0, 12).map((field) => {
    const sensitive = /password|secret|token|credit|card|email|phone|address|ssn/i.test(`${field.name} ${field.type}`);
    const value = sensitive ? "[redacted]" : String(field.value ?? "").slice(0, 80);
    return `${field.name || field.type || "field"}=${value}`;
  });
  return JSON.stringify({
    url: page.url.slice(0, 500),
    title: page.title.slice(0, 240),
    text: page.text.slice(0, 2400),
    fields
  });
}

const USER_QUIET_WINDOW_MS = 800;
const SIGNAL_POLL_MS = 150;
// The Rust provider adapter has a bounded 45s request timeout. Keep a small
// response grace so a slow but configured reasoning model cannot leave the
// sidecar occupied after the client has abandoned the request.
const EXTERNAL_REASONING_TIMEOUT_MS = 90_000;
// Action planning includes cold-start model loading and bounded provider retries.
// Keep its transport deadline independent from the shorter effect-capture budget.
const TASK_ACTION_PLANNING_TIMEOUT_MS = 210_000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(operation: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeout: NodeJS.Timeout | undefined;
  return Promise.race([
    operation,
    new Promise<T>((_, reject) => {
      timeout = setTimeout(() => reject(new Error(`${label} exceeded ${timeoutMs} ms`)), timeoutMs);
    })
  ]).finally(() => {
    if (timeout) clearTimeout(timeout);
  });
}

type UserSupport =
  | { kind: "guidance"; messages: string[] }
  | { kind: "intervention"; snapshot: { sequence: number; lastAt: number; origin: "human" | "unknown" } };

function observedActivityGuidance(
  origin: "human" | "unknown",
  humanMessage: string,
  unknownMessage: string
): string {
  return origin === "human" ? humanMessage : unknownMessage;
}

function textTargetProblem(action: SidecarAction, marks: MarkedElement[]): string | null {
  if (action.actionType !== "type") return null;
  if (typeof action.targetId !== "number") {
    return "The text action has no target ID from the current observation. Choose an observed editable control.";
  }
  const target = marks.find((mark) => mark.id === action.targetId);
  if (!target) {
    return `Target ${action.targetId} is absent from the current observation. Reobserve and choose a current editable control.`;
  }
  if (target.disabled) {
    return `Target ${action.targetId} is disabled. Choose another enabled editable control from the current observation.`;
  }
  if (target.readOnly || target.editable === false) {
    return `Target ${action.targetId} is not editable. Choose a current control marked editable=true; do not repeat this text action on the same target.`;
  }
  return null;
}

function actionFailureGuidance(action: SidecarAction, detail?: string): string {
  const failure = detail?.toLowerCase() ?? "";
  const target = typeof action.targetId === "number" ? ` target ${action.targetId}` : "";
  if (failure.includes("not editable") || failure.includes("no editable element")) {
    return `The ${action.actionType}${target} failed because the target is not editable. Choose a current control marked editable=true.`;
  }
  if (failure.includes("disabled")) {
    return `The ${action.actionType}${target} failed because the target is disabled. Choose another enabled target from the current observation.`;
  }
  if (failure.includes("no longer available") || failure.includes("stale") || failure.includes("changed during")) {
    return `The ${action.actionType}${target} used a stale target. Reobserve and choose a target from the current page.`;
  }
  if (detail) {
    return `The browser executor failed the ${action.actionType}${target} action. Inspect the fresh page and choose a different testable action.`;
  }
  return `The ${action.actionType}${target} action produced no observable page change. Reassess the current page and choose a different testable action.`;
}

function truncateUtf8Tail(value: string, maxBytes: number): string {
  const characters = Array.from(value);
  let output = "";
  let bytes = 0;
  for (let index = characters.length - 1; index >= 0; index -= 1) {
    const character = characters[index];
    const characterBytes = new TextEncoder().encode(character).length;
    if (bytes + characterBytes > maxBytes) break;
    output = `${character}${output}`;
    bytes += characterBytes;
  }
  return output;
}

function strategyWithLatestRecoveryFeedback(strategy: string, feedback: string): string {
  const note = `LATEST RECOVERY FEEDBACK: ${feedback}`;
  const noteBytes = new TextEncoder().encode(note).length;
  // Keep recent user guidance and the feedback inside the sidecar's byte limit.
  return `${truncateUtf8Tail(strategy, Math.max(0, 1_350 - noteBytes - 1))}\n${note}`;
}

async function waitForHumanQuiet(
  options: BrowserTaskOptions,
  initial: { sequence: number; lastAt: number; origin: "human" | "unknown" },
  cancelled: () => void
) {
  let latest = initial;
  while (latest.lastAt > 0 && Date.now() - latest.lastAt < USER_QUIET_WINDOW_MS) {
    cancelled();
    await delay(SIGNAL_POLL_MS);
    const current = options.getHumanInteraction?.();
    if (current && current.sequence >= latest.sequence) latest = current;
  }
  return latest;
}

async function waitForUserSupport(
  options: BrowserTaskOptions,
  afterActivitySequence: number,
  cancelled: () => void
): Promise<UserSupport> {
  for (;;) {
    cancelled();
    const guidance = options.takeUserGuidance?.() ?? [];
    if (guidance.length) return { kind: "guidance", messages: guidance };
    const snapshot = options.getHumanInteraction?.();
    if (snapshot && snapshot.sequence !== afterActivitySequence) {
      return {
        kind: "intervention",
        snapshot: await waitForHumanQuiet(options, snapshot, cancelled)
      };
    }
    await delay(SIGNAL_POLL_MS);
  }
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
  let currentObjective = instruction;
  let objectiveRevision = 1;
  let taskEventSequence = 0;
  const traceAgentEvent = (entry: Record<string, unknown>): void => {
    const safe: Record<string, unknown> = {
      eventSequence: ++taskEventSequence,
      timestamp: Date.now(),
      taskId: sidecarTaskId,
      profileId: options.browserScope.profileId,
      tabId: options.browserScope.tabId,
      objectiveRevision
    };
    const allowed = new Set([
      "event", "actionId", "generation", "beforeGeneration", "afterGeneration",
      "invalidations", "reason", "reasonCode", "executionStatus", "effect", "impact",
      "assessor", "taskStatus", "status", "completed", "trigger", "actionCount",
      "verifiedCompletedSteps", "stepCount", "source", "origin", "provider", "model",
      "phase", "retryCount", "attempt", "latencyMs", "stale", "risk", "actionType"
    ]);
    for (const [key, value] of Object.entries(entry)) {
      if (!allowed.has(key)) continue;
      if (typeof value === "number" && Number.isFinite(value)) safe[key] = value;
      else if (typeof value === "boolean") safe[key] = value;
      else if (typeof value === "string") {
        if (key === "actionType" && !["click", "type", "select", "key", "scroll", "navigate", "back", "wait", "visual_ground", "finish"].includes(value)) continue;
        const token = value.trim().replace(/[^a-zA-Z0-9_.:-]/g, "_").slice(0, 96);
        if (token) safe[key] = token;
      }
    }
    const actionType = (entry.action as { actionType?: unknown } | undefined)?.actionType;
    if (typeof actionType === "string" && ["click", "type", "select", "key", "scroll", "navigate", "back", "wait", "visual_ground", "finish"].includes(actionType)) {
      safe.actionType = actionType;
    }
    deps.log(safe);
  };
  let lastGatedObservationSignature = "";
  let pendingEffectCheck: PendingEffectCheck | null = null;
  let pendingBrowserAction: { actionId: string; actionType: string; generation: number } | null =
    null;
  let lastVisualGrounding: { x: number; y: number; previousPageText: string } | null = null;
  let activitySequence = options.getHumanInteraction?.().sequence ?? 0;
  const result = (success: boolean, reply: string, modeOverride?: AssistantInteractionResult["mode"]): AssistantInteractionResult => ({
    raw: "",
    reply,
    execution,
    success,
    mode: modeOverride ?? (success ? "parsed" : "aborted"),
    parsed: {
      reply,
      commands: [],
      plan,
      currentStep: plan.filter((s) => s.status === "completed").length,
      mode: "execute_plan"
    },
    ...(modeOverride === "suspended" ? { taskId: sidecarTaskId, suspended: true } : {})
  });
  const cancelled = () => {
    if (deps.isCancelled?.()) throw new Error("Interação cancelada pelo usuário.");
  };
  const ensureBrowserScope = async (): Promise<boolean> => {
    const browserManager = deps.browserManager;
    if (!browserManager) return false;
    if (browserScopeIsCurrent(browserManager, options.browserScope)) return true;
    if (!browserManager.attachToTab) return false;
    await browserManager.attachToTab(options.browserScope.tabId);
    return browserScopeIsCurrent(browserManager, options.browserScope);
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
    if (!sidecar.status.capabilities.includes("agent.objective-revision.v1")) {
      throw new Error("O serviço Rust não oferece revisões de objetivo para invalidar decisões obsoletas.");
    }
    if (!sidecar.status.capabilities.includes("agent.completion-assessment.v1")) {
      throw new Error("O serviço Rust não oferece avaliação final do objetivo; a tarefa não pode declarar conclusão com segurança.");
    }
    if (!sidecar.status.capabilities.includes("agent.task-suspension.v1")) {
      throw new Error("O serviço Rust não oferece suspensão retomável no limite global de ações.");
    }
    if (!(await ensureBrowserScope())) {
      throw new Error("A aba ou o perfil ativo não corresponde ao escopo desta tarefa do navegador.");
    }
    const verificationLimits = validateEffectVerificationLimits(options.effectVerificationLimits);
    const capturePreActionFrame = async (
      expectedPage: PageObservation
    ): Promise<{ imageBase64: string; fingerprint: string } | undefined> => {
      const manager = deps.browserManager;
      const model = options.actionPlannerModel ?? options.plannerModel;
      if (!manager || !options.planner || !model ||
          !sidecar.status.capabilities.includes("providers.vision-assessment.v2")) return undefined;
      // Keep room for both base64 frames, prompt, schema, and provenance in one sidecar request.
      const frameLimit = Math.floor(Math.min(
        verificationLimits.maxCaptureBytes,
        Math.max(0, verificationLimits.maxPayloadBytes - 256 * 1024) * 3 / 8
      ));
      if (frameLimit < 32 * 1024) return undefined;
      try {
        if (!(await ensureBrowserScope())) return undefined;
        const beforeCapture = await manager.evaluate<PageObservation>(TASK_OBSERVATION);
        if (!beforeCapture || signature(beforeCapture) !== signature(expectedPage)) return undefined;
        const tabBefore = manager.getCurrentTabId?.();
        const imageBase64 = await manager.captureScreenshot?.(options.browserScope.tabId, {
          maxBytes: frameLimit,
          maxWidth: verificationLimits.maxCaptureWidth,
          maxHeight: verificationLimits.maxCaptureHeight
        });
        const afterCapture = await manager.evaluate<PageObservation>(TASK_OBSERVATION);
        const tabAfter = manager.getCurrentTabId?.();
        if (!imageBase64 || !afterCapture ||
            signature(afterCapture) !== signature(expectedPage) ||
            !browserScopeIsCurrent(manager, options.browserScope) ||
            (manager.getCurrentTabId && (tabBefore !== options.browserScope.tabId || tabAfter !== options.browserScope.tabId))) {
          return undefined;
        }
        const imageBytes = Buffer.byteLength(imageBase64, "base64");
        if (imageBytes > verificationLimits.maxCaptureBytes ||
            Buffer.byteLength(imageBase64, "utf8") > verificationLimits.maxPayloadBytes ||
            afterCapture.width > verificationLimits.maxCaptureWidth ||
            afterCapture.height > verificationLimits.maxCaptureHeight) return undefined;
        return {
          imageBase64,
          fingerprint: createHash("sha256").update(Buffer.from(imageBase64, "base64")).digest("hex")
        };
      } catch {
        return undefined;
      }
    };
    sidecarTaskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const routeNames: Record<string, string> = {
      direct_local_action: "DirectLocalAction",
      complex_cloud_escalation: "ComplexCloudEscalation",
      direct_chat: "DirectChat"
    };
    let route: string = options.resumeTaskId
      ? "DirectLocalAction"
      : routeNames[await sidecar.classifyInstruction(instruction, Boolean(options.planner))] ??
        "DirectLocalAction";
    cancelled();
    if (deps.decisionGate && !options.resumeTaskId) {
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
    const softActionBudget = Math.min(1_000, Math.max(1, options.maxSteps ?? 40));
    const budgetExtension = Math.min(1_000, Math.max(1, options.globalActionBudget ?? 1_000));
    let hardActionBudget = budgetExtension;
    let actionBudget = softActionBudget;
    let step = 0;
    let lastObservedState = "";
    let lastGoalAssessmentKey = "";
    let pendingIntervention: { sequence: number; lastAt: number; origin: "human" | "unknown" } | null = null;
    let started: { route: string; state: import("./rust_sidecar_client").SidecarAgentState };
    if (options.resumeTaskId) {
      sidecarTaskId = options.resumeTaskId;
      const resumed = await sidecar.resumeTask(
        sidecarTaskId,
        options.browserScope,
        budgetExtension
      );
      currentObjective = options.resumeObjective ?? instruction;
      objectiveRevision = resumed.objectiveRevision;
      if (options.resumeObjectiveRevision !== undefined && options.resumeObjectiveRevision !== resumed.objectiveRevision) {
        traceAgentEvent({
          event: "resume-objective-revision-reconciled",
          taskId: sidecarTaskId,
          checkpointRevision: options.resumeObjectiveRevision,
          authoritativeRevision: resumed.objectiveRevision
        });
      }
      observationGeneration = resumed.observationGeneration;
      step = resumed.state.step_count;
      hardActionBudget = step + budgetExtension;
      actionBudget = Math.min(
        hardActionBudget,
        (Math.floor(step / softActionBudget) + 1) * softActionBudget
      );
      started = { route: "resumed_task", state: resumed.state };
    } else {
      started = await sidecar.startTask(
        sidecarTaskId,
        instruction,
        Boolean(options.planner),
        options.browserScope.profileId,
        options.browserScope.tabId,
        sidecarRoutes[route],
        budgetExtension,
        options.permissionRules,
        verificationLimits
      );
    }
    traceAgentEvent({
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
    // Messages received from this point onward steer the live task instead of
    // starting another chat run.
    options.onTaskStarted?.();
    let strategy = options.resumeStrategy ?? instruction;
    const objectiveChangeSchema = {
      type: "object",
      properties: {
        objective_changed: { type: "boolean" },
        objective: { type: ["string", "null"] },
        confidence: { type: "number", minimum: 0, maximum: 1 }
      },
      required: ["objective_changed", "objective", "confidence"],
      additionalProperties: false
    } as const;
    const classifyObjectiveChange = async (messages: string[]) => {
      const userGuidance = messages.map((message) => message.slice(0, 2_000)).join("\n").slice(0, 4_000);
      const prompt = [
        "Classify whether the user's latest message changes the requested end goal or only gives operational guidance for continuing the same task.",
        "A request to continue, try again, or 'se vira' does not change the objective. A different deliverable or destination does.",
        "Return JSON only: objective_changed (boolean), objective (the concise replacement objective or null), confidence (0 to 1). Do not invent a goal.",
        `Current objective: ${currentObjective.slice(0, 2_000)}`,
        `Latest user guidance: ${userGuidance}`
      ].join("\n\n");
      const parse = (raw: string) => {
        const match = raw.match(/\{[\s\S]*\}/);
        if (!match) throw new Error("objective classifier returned no JSON object");
        const value = JSON.parse(match[0]) as Record<string, unknown>;
        if (typeof value.objective_changed !== "boolean" ||
            typeof value.confidence !== "number" || value.confidence < 0 || value.confidence > 1 ||
            !(typeof value.objective === "string" || value.objective === null)) {
          throw new Error("objective classifier returned invalid fields");
        }
        const nextObjective = typeof value.objective === "string" ? value.objective.trim() : "";
        return value.objective_changed && value.confidence >= 0.8 && nextObjective
          ? nextObjective
          : undefined;
      };
      try {
        const local = await withTimeout(options.reasoning.chat({
          messages: [{ role: "user", content: prompt }],
          format: "json",
          schema: objectiveChangeSchema as unknown as Record<string, unknown>,
          options: { max_tokens: 180, temperature: 0 }
        }), Math.min(verificationLimits.inferenceTimeoutMs, 8_000), "Local objective-change classification");
        const objective = parse(local.response);
        if (objective) return objective;
      } catch (error) {
        // If classifying intent is uncertain, retain the original objective
        // and treat the message as task guidance instead of blocking resumption.
        traceAgentEvent({ event: "objective-change-classification-unavailable", taskId: sidecarTaskId, reason: error instanceof Error ? error.name : "unknown" });
      }
      return undefined;
    };
    const incorporateUserGuidance = async (messages: string[], nextStep: string) => {
      await sidecar.recordTaskIntervention(sidecarTaskId, "human", "unchanged");
      const revisedObjective = await classifyObjectiveChange(messages);
      if (revisedObjective && revisedObjective !== currentObjective) {
        const update = await sidecar.updateTaskObjective(sidecarTaskId, revisedObjective);
        if (update.changed) {
          currentObjective = revisedObjective;
          objectiveRevision = update.objectiveRevision;
          if (pendingEffectCheck) {
            pendingEffectCheck.planStep.status = "failed";
            pendingEffectCheck.beforeImageBase64 = undefined;
            pendingEffectCheck = null;
          }
          strategy = currentObjective;
          traceAgentEvent({ event: "task-objective-revised", taskId: sidecarTaskId, objectiveRevision });
        }
      } else {
        strategy = `${strategy}\nInstrução mais recente do usuário: ${messages.join("\n")}. ${nextStep}`;
      }
      await sidecar.setTaskStrategy(sidecarTaskId, strategy);
    };
    const assessEffect = async (
      pending: PendingEffectCheck,
      after: PageObservation,
      afterGeneration: number,
      afterFingerprint: string
    ): Promise<SidecarEffectAssessment> => {
      const beforeSummary = compactEffectPage(pending.before);
      const afterSummary = compactEffectPage(after);
      const triage = await deps.decisionGate?.evaluate({
        gate: "effect-triage",
        state: {
          objective: currentObjective.slice(0, 1_000),
          expectedEffect: pending.expectedOutcome,
          actionType: pending.actionType,
          executionStatus: pending.executionStatus,
          before: beforeSummary,
          after: afterSummary,
          pageChanged: signature(pending.before) !== signature(after),
          recentActionTypes: plan.slice(-4).map((item) => ({ action: item.action, status: item.status })),
          evidenceLimitations: {
            stabilizationTimedOut: Boolean(pending.stabilizationTimedOut),
            preActionFrameAvailable: Boolean(pending.beforeImageBase64),
            beforeTextTruncated: pending.before.text.length > 2_400,
            afterTextTruncated: after.text.length > 2_400,
            beforeFieldsTruncated: pending.before.fields.length > 12,
            afterFieldsTruncated: after.fields.length > 12,
            visualViewportWithinConfiguredBounds:
              after.width <= verificationLimits.maxCaptureWidth && after.height <= verificationLimits.maxCaptureHeight
          }
        },
        questions: {
          verificationPath: {
            type: "choice",
            instructions:
              "Choose what evidence path the reasoning model should use. This is triage only; do not decide whether the task succeeded.",
            options: {
              structured_sufficient: "The text and structured page observations are sufficient for reasoning.",
              visual_needed: "The reasoning model should also inspect the current page visually.",
              uncertain: "The available structure is incomplete, contradictory, or too weak."
            }
          }
        },
        fallback: "uncertain",
        allowedBranches: ["structured_sufficient", "visual_needed", "uncertain"]
      });
      const useVisual = !triage?.applied || triage.effectiveBranch !== "structured_sufficient";
      // Effect and completion assessments require the reasoning/controller
      // model. The action model remains a fallback only when no controller is
      // configured; it must not take precedence merely because it plans clicks.
      const externalModel = options.plannerModel ?? options.actionPlannerModel;
      const externalReasoningTimeoutMs = Math.max(
        verificationLimits.inferenceTimeoutMs,
        EXTERNAL_REASONING_TIMEOUT_MS
      );
      let screenshot: string | undefined;
      let screenshotFingerprint: string | undefined;
      let visualFrameAvailable = false;
      let visualFailure = "";
      if (useVisual) {
        const browserManager = deps.browserManager;
        const canRouteImage = Boolean(
          browserManager && options.planner && externalModel &&
          sidecar.status.capabilities.includes("providers.vision-assessment.v2")
        );
        if (!canRouteImage) {
          visualFailure = "No configured reasoning model can receive the screenshot directly.";
        } else {
          try {
            const beforeFrame = await browserManager!.evaluate<PageObservation>(TASK_OBSERVATION);
            const tabBefore = browserManager!.getCurrentTabId?.();
            screenshot = await browserManager!.captureScreenshot?.(options.browserScope.tabId, {
              maxBytes: verificationLimits.maxCaptureBytes,
              maxWidth: verificationLimits.maxCaptureWidth,
              maxHeight: verificationLimits.maxCaptureHeight
            });
            const afterFrame = await browserManager!.evaluate<PageObservation>(TASK_OBSERVATION);
            const tabAfter = browserManager!.getCurrentTabId?.();
            const sameObservedState = Boolean(
              beforeFrame && afterFrame &&
              signature(beforeFrame) === signature(after) &&
              signature(afterFrame) === signature(after) &&
              browserScopeIsCurrent(browserManager as unknown as AssistantExecutionDeps["browserManager"], options.browserScope) &&
              (!browserManager!.getCurrentTabId ||
                (tabBefore === options.browserScope.tabId && tabAfter === options.browserScope.tabId))
            );
            const frameWithinBounds = typeof screenshot === "string" &&
              Buffer.byteLength(screenshot, "base64") <= verificationLimits.maxCaptureBytes &&
              Buffer.byteLength(screenshot, "utf8") + Buffer.byteLength(pending.beforeImageBase64 ?? "", "utf8") + pending.expectedOutcome.length <= verificationLimits.maxPayloadBytes &&
              after.width <= verificationLimits.maxCaptureWidth && after.height <= verificationLimits.maxCaptureHeight;
            if (!sameObservedState) {
              visualFailure = "The page or active tab changed while the visual frame was being captured.";
              screenshot = undefined;
            } else if (!frameWithinBounds) {
              visualFailure = "The screenshot is unavailable or exceeds the configured capture bounds.";
              screenshot = undefined;
            } else {
              screenshotFingerprint = createHash("sha256")
                .update(Buffer.from(screenshot as string, "base64"))
                .digest("hex");
              visualFrameAvailable = true;
            }
          } catch (error) {
            screenshot = undefined;
            visualFailure = `Screenshot capture failed: ${error instanceof Error ? error.name : "unknown"}.`;
          }
        }
      }
      const prompt = [
        "Verify the consequence of one browser action against its expected effect and the original user objective.",
        "A dispatched command, a changed URL, or any page change alone is not proof. Assess effect and task impact independently.",
        "Use only the supplied observations. If evidence is incomplete or conflicting, choose uncertain and explain why.",
        "Cite both before_page and after_page for every effect assessment. Cite visual_after only if you directly inspected the attached original after-image; cite visual_before only if the original before-image was attached and directly inspected.",
        "For visual verification, cite visual_after only if you directly inspected the original image attached to this request; a tool-generated caption is not a substitute.",
        pending.beforeImageBase64
          ? "A visual_before frame from the same task profile, tab, and pre-action page generation is attached. Cite visual_before only if you directly inspected that original image. Compare it with visual_after without assuming that visual similarity or difference alone proves task success."
          : "No consistent pre-action frame is available. Assess only from the supplied current evidence and do not invent a visual comparison or cite visual_before.",
        "Return exactly one JSON object matching the schema.",
        `Original objective: ${currentObjective.slice(0, 1_000)}`,
        `Action: ${pending.actionType}; operational execution: ${pending.executionStatus}`,
        pending.interventionOrigin
          ? `An ${pending.interventionOrigin} intervention occurred before this after-observation. Do not attribute intervening changes to the automated action; assess its effect as uncertain while assessing impact on the original objective independently.`
          : "No intervening user action was detected between dispatch and the current observation.",
        pending.stabilizationTimedOut
          ? "The page did not stabilize within the configured bounded window; treat transient or incomplete evidence as uncertain."
          : "The page observation was allowed its configured bounded stabilization window.",
        `Expected effect: ${pending.expectedOutcome}`,
        `BEFORE PAGE (reference before_page): ${beforeSummary}`,
        `AFTER PAGE (reference after_page): ${afterSummary}`,
        `Visual verification requested: ${useVisual}`,
        `Original after screenshot attached to this request: ${visualFrameAvailable}`,
        `Original before screenshot attached to this request: ${Boolean(pending.beforeImageBase64)}`,
        visualFailure ? `Visual limitation: ${visualFailure}` : ""
      ].join("\n\n");
      const parse = (raw: string) => {
        const parsed = parseEffectDecision(raw);
        if (parsed.evidence.includes("visual_before") && !pending.beforeImageBase64) {
          throw new Error("effect assessor cited a pre-action image that was not attached");
        }
        return parsed;
      };
      let decision: ParsedEffectDecision;
      let assessor: "local_reasoning" | "external_reasoning" = "local_reasoning";
      let directlyVerifiedVisual = false;
      if (useVisual && visualFrameAvailable && options.planner && externalModel) {
        try {
          const requestVisualAssessment = (requestPrompt: string, timeoutMs: number) =>
            withTimeout(sidecar.assessWithProviderVision(
              options.planner!.provider,
              externalModel!,
              {
              taskId: pending.taskId,
              profileId: options.browserScope.profileId,
              tabId: options.browserScope.tabId,
              objectiveRevision: pending.objectiveRevision,
              actionId: pending.actionId,
              generation: afterGeneration,
              beforeGeneration: pending.beforeImageBase64 ? pending.beforeGeneration : undefined,
              beforeFingerprint: pending.beforeImageBase64 ? pending.beforeImageFingerprint : undefined
            },
            requestPrompt,
            screenshot as string,
            {
              endpoint: options.planner!.endpoint,
              schema: EFFECT_DECISION_SCHEMA as unknown as Record<string, unknown>,
              timeoutMs,
              beforeImageBase64: pending.beforeImageBase64
            }
          ), timeoutMs, "External multimodal effect assessment");
          const startedAt = Date.now();
          const raw = await requestVisualAssessment(prompt, verificationLimits.inferenceTimeoutMs);
          try {
            decision = parse(raw);
          } catch (firstParseError) {
            const remainingMs = verificationLimits.inferenceTimeoutMs - (Date.now() - startedAt);
            if (remainingMs < 1_000) throw firstParseError;
            traceAgentEvent({ event: "visual-effect-output-repair", taskId: pending.taskId, objectiveRevision: pending.objectiveRevision, actionId: pending.actionId, generation: afterGeneration, reason: "invalid_effect_assessment_contract" });
            const repairPrompt = [
              prompt,
              `OUTPUT REPAIR: The previous response for this exact request did not satisfy the effect-assessment contract (${firstParseError instanceof Error ? firstParseError.message : "invalid response"}). Reassess the same attached original screenshot and page observations. Cite both before_page and after_page, include visual_after only if you directly inspected the attached after-image, and return every required field with no extra keys or markdown. Do not copy or discuss the previous response.`
            ].join("\n\n");
            const repairedRaw = await requestVisualAssessment(repairPrompt, remainingMs);
            decision = parse(repairedRaw);
          }
          assessor = "external_reasoning";
          directlyVerifiedVisual = decision.evidence.includes("visual_after");
          if (!directlyVerifiedVisual) {
            decision.effect = "uncertain";
            decision.uncertainty = "The visual reasoning response did not cite the original screenshot as evidence.";
          }
        } catch (error) {
          traceAgentEvent({ event: "visual-effect-provider-failed", taskId: pending.taskId, objectiveRevision: pending.objectiveRevision, actionId: pending.actionId, generation: afterGeneration, reason: error instanceof Error ? error.name : "unknown" });
          const localPrompt = `${prompt}\n\nThe original screenshot could not be verified by the configured visual reasoning model (${visualFailure || (error instanceof Error ? error.name : "provider failure")}). Assess impact from structured evidence only and return effect=uncertain; do not claim to have inspected the image.`;
          try {
            const local = await withTimeout(options.reasoning.chat({
              messages: [{ role: "user", content: localPrompt }],
              format: "json",
              schema: EFFECT_DECISION_SCHEMA as unknown as Record<string, unknown>,
              options: { max_tokens: 320, temperature: 0 }
            }), verificationLimits.inferenceTimeoutMs, "Local limited effect assessment");
            decision = parse(local.response);
            decision.effect = "uncertain";
            decision.uncertainty = `Visual verification unavailable: ${error instanceof Error ? error.name : "provider failure"}.`;
          } catch (localError) {
            decision = {
              effect: "uncertain",
              impact: "uncertain",
              evidence: ["before_page", "after_page"],
              uncertainty: `Visual reasoning and structured fallback failed: ${localError instanceof Error ? localError.name : "unknown"}.`
            };
            assessor = "runtime_invalidation" as typeof assessor;
          }
        } finally {
          screenshot = undefined;
        }
      } else {
        const textOnlyPrompt = useVisual
          ? `${prompt}\n\nThe actual image was not inspected by a vision-capable reasoning model. The effect MUST be uncertain; assess task impact only from the structured page evidence.`
          : prompt;
        try {
          const local = await withTimeout(options.reasoning.chat({
            messages: [{ role: "user", content: textOnlyPrompt }],
            format: "json",
            schema: EFFECT_DECISION_SCHEMA as unknown as Record<string, unknown>,
            options: { max_tokens: 320, temperature: 0 }
          }), verificationLimits.inferenceTimeoutMs, "Local effect assessment");
          decision = parse(local.response);
          if (useVisual) {
            decision.effect = "uncertain";
            decision.uncertainty = visualFailure || "No reasoning model directly inspected the requested visual evidence.";
          }
        } catch (localError) {
          decision = {
            effect: "uncertain",
            impact: "uncertain",
            evidence: ["before_page", "after_page"],
            uncertainty: `Reasoning assessment failed: ${localError instanceof Error ? localError.name : "unknown"}.`
          };
          assessor = "runtime_invalidation" as typeof assessor;
        }
        if (!useVisual &&
            (decision.effect === "uncertain" || decision.impact === "uncertain") &&
            options.planner && externalModel) {
          traceAgentEvent({
            event: "effect-assessment-escalated",
            taskId: pending.taskId,
            objectiveRevision: pending.objectiveRevision,
            actionId: pending.actionId,
            generation: afterGeneration,
            reason: decision.uncertainty ? "local_assessment_uncertain" : "local_impact_uncertain"
          });
          try {
            const raw = await withTimeout(sidecar.planWithProvider(
              options.planner.provider,
              externalModel,
              [{ role: "user", content: textOnlyPrompt }],
              { endpoint: options.planner.endpoint, schema: EFFECT_DECISION_SCHEMA as unknown as Record<string, unknown>, timeoutMs: externalReasoningTimeoutMs }
            ), externalReasoningTimeoutMs, "External effect assessment");
            decision = parse(raw);
            assessor = "external_reasoning";
          } catch (externalError) {
            traceAgentEvent({
              event: "external-effect-assessment-failed",
              taskId: pending.taskId,
              objectiveRevision: pending.objectiveRevision,
              actionId: pending.actionId,
              generation: afterGeneration,
              reason: externalError instanceof Error ? externalError.name : "unknown"
            });
            decision = {
              ...decision,
              effect: "uncertain",
              impact: "uncertain",
              uncertainty: `Local and external reasoning could not resolve the effect: ${externalError instanceof Error ? externalError.name : "unknown"}.`
            };
            assessor = "runtime_invalidation" as typeof assessor;
          }
        }
      }
      if (useVisual && !directlyVerifiedVisual) {
        decision.effect = "uncertain";
        decision.uncertainty ||= visualFailure || "The image was not directly assessed by a reasoning-capable visual model.";
      }
      if (pending.interventionOrigin) {
        decision.effect = "uncertain";
        decision.uncertainty = `An ${pending.interventionOrigin} intervention occurred before the after-observation, so the automated action's effect cannot be attributed reliably.`;
      }
      const allowedEvidence = new Set(decision.evidence);
      const evidence: SidecarEffectAssessment["evidence"] = [];
      if (allowedEvidence.has("before_page")) evidence.push({ generation: pending.beforeGeneration, source: "page_observation", fingerprint: pending.beforeFingerprint });
      if (allowedEvidence.has("after_page")) evidence.push({ generation: afterGeneration, source: "page_observation", fingerprint: afterFingerprint });
      if (allowedEvidence.has("visual_after") && directlyVerifiedVisual && screenshotFingerprint) {
        evidence.push({ generation: afterGeneration, source: "visual_reasoning_model", fingerprint: screenshotFingerprint });
      }
      if (allowedEvidence.has("visual_before") && directlyVerifiedVisual && pending.beforeImageFingerprint) {
        evidence.push({ generation: pending.beforeGeneration, source: "visual_reasoning_model", fingerprint: pending.beforeImageFingerprint });
      }
      return {
        taskId: pending.taskId,
        objectiveRevision: pending.objectiveRevision,
        actionId: pending.actionId,
        beforeGeneration: pending.beforeGeneration,
        afterGeneration,
        effect: decision.effect,
        impact: decision.impact,
        evidence,
        assessor: assessor as SidecarEffectAssessment["assessor"],
        uncertainty: decision.uncertainty
      };
    };
    const assessCompletionProposal = async (
      decision: Extract<SidecarTaskDecision, { kind: "action" }> | undefined,
      page: PageObservation,
      generation: number,
      observationFingerprint: string
    ): Promise<{ assessment?: SidecarTaskCompletionAssessment; stale: boolean; explanation: string }> => {
      const objectiveRevisionAtStart = objectiveRevision;
      const proposalActionId = decision?.action.actionId;
      const proposalThought = decision?.action.thought ?? "";
      const quote = decision?.action.value?.trim() ?? "";
      const externalReasoningTimeoutMs = Math.max(
        verificationLimits.inferenceTimeoutMs,
        EXTERNAL_REASONING_TIMEOUT_MS
      );
      if (decision && (quote.length < 3 || !page.text.toLowerCase().includes(quote.toLowerCase()))) {
        return { stale: false, explanation: "The proposed finish did not include a current, exact page quote." };
      }
      const prompt = [
        "TASK COMPLETION ASSESSMENT: decide whether the original user-requested deliverable is actually present now. This assessment may be initiated by the runtime after a verified action; it does not require the planner to propose finish.",
        "A proposed finish action, dispatched command, changed URL, focused control, or value still present in an editable field is not proof that the requested delivery occurred.",
        "For a request to search or retrieve information, require the resulting content to be visible; if the user asked for an answer, require that answer to be supported by the current page evidence.",
        "Use the user's original objective, not an intermediate action goal. Return status=complete only when the requested delivery is evidenced; return pending when a grounded next step remains; return uncertain when current evidence cannot decide. Keep completed=true exactly when status is complete.",
        "Cite page_after only for current structured page content. Cite visual_after only if you directly inspected the original image attached to this request. Do not infer image content from a caption.",
        "Return exactly one JSON object matching the schema.",
        `Original objective: ${currentObjective.slice(0, 1_000)}`,
        `Proposed finish rationale: ${proposalThought ? proposalThought.slice(0, 400) : "None; the runtime initiated this objective reconciliation."}`,
        `Proposed exact page quote: ${quote ? quote.slice(0, 240) : "None; cite current page evidence if completion is supported."}`,
        `CURRENT PAGE (reference page_after): ${compactEffectPage(page)}`
      ].join("\n\n");
      const triage = await deps.decisionGate?.evaluate({
        gate: "completion-triage",
        state: {
          objective: currentObjective.slice(0, 1_000),
          proposedDelivery: proposalThought.slice(0, 400),
          quote: quote.slice(0, 240),
          page: compactEffectPage(page)
        },
        questions: {
          verificationPath: {
            type: "choice",
            instructions: "Choose what evidence path the reasoning model needs to verify the requested delivery. This is triage only; do not decide completion.",
            options: {
              structured_sufficient: "Current text and structured page evidence are sufficient for reasoning.",
              visual_needed: "The reasoning model must also inspect the current page image.",
              uncertain: "The available evidence may be incomplete or contradictory."
            }
          }
        },
        fallback: "structured_sufficient",
        allowedBranches: ["structured_sufficient", "visual_needed", "uncertain"]
      });
      const useVisual = !triage?.applied || triage.effectiveBranch !== "structured_sufficient";
      const externalModel = options.plannerModel ?? options.actionPlannerModel;
      let screenshot: string | undefined;
      let screenshotFingerprint: string | undefined;
      let parsed: ParsedCompletionDecision | undefined;
      let assessor: SidecarTaskCompletionAssessment["assessor"] = "local_reasoning";
      let failure = "";
      if (useVisual) {
        const canRouteImage = Boolean(
          options.planner && externalModel &&
          sidecar.status.capabilities.includes("providers.vision-assessment.v2")
        );
        if (!canRouteImage) {
          return { stale: false, explanation: "Laya triage requires visual reasoning, but no configured reasoning model can receive the original screenshot." };
        }
        try {
          const browserManager = deps.browserManager;
          const beforeFrame = await browserManager!.evaluate<PageObservation>(TASK_OBSERVATION);
          const tabBefore = browserManager!.getCurrentTabId?.();
          screenshot = await browserManager!.captureScreenshot?.(options.browserScope.tabId, {
            maxBytes: verificationLimits.maxCaptureBytes,
            maxWidth: verificationLimits.maxCaptureWidth,
            maxHeight: verificationLimits.maxCaptureHeight
          });
          const afterFrame = await browserManager!.evaluate<PageObservation>(TASK_OBSERVATION);
          const tabAfter = browserManager!.getCurrentTabId?.();
          const sameFrame = Boolean(
            beforeFrame && afterFrame && signature(beforeFrame) === signature(page) && signature(afterFrame) === signature(page) &&
            browserScopeIsCurrent(browserManager as unknown as AssistantExecutionDeps["browserManager"], options.browserScope) &&
            (!browserManager!.getCurrentTabId || (tabBefore === options.browserScope.tabId && tabAfter === options.browserScope.tabId))
          );
          if (!sameFrame || typeof screenshot !== "string" ||
              Buffer.byteLength(screenshot, "base64") > verificationLimits.maxCaptureBytes ||
              Buffer.byteLength(screenshot, "utf8") + prompt.length > verificationLimits.maxPayloadBytes ||
              page.width > verificationLimits.maxCaptureWidth || page.height > verificationLimits.maxCaptureHeight) {
            return { stale: !sameFrame, explanation: "The current visual frame was missing, oversized, or inconsistent with the observed page." };
          }
          screenshotFingerprint = createHash("sha256").update(Buffer.from(screenshot, "base64")).digest("hex");
          const raw = await withTimeout(sidecar.assessWithProviderVision(
            options.planner!.provider,
            externalModel!,
            { taskId: sidecarTaskId, profileId: options.browserScope.profileId, tabId: options.browserScope.tabId,
              objectiveRevision: objectiveRevisionAtStart,
              actionId: proposalActionId ?? `goal-${objectiveRevisionAtStart}-${generation}`,
              generation },
            `${prompt}\n\nOriginal screenshot attached to this request: true`,
            screenshot,
            { endpoint: options.planner!.endpoint, schema: COMPLETION_DECISION_SCHEMA as unknown as Record<string, unknown>, timeoutMs: verificationLimits.inferenceTimeoutMs }
          ), verificationLimits.inferenceTimeoutMs, "External visual completion assessment");
          parsed = parseCompletionDecision(raw, true);
          assessor = "external_reasoning";
          if (!parsed.evidence.includes("visual_after")) throw new Error("visual assessor did not cite the attached image");
          if (parsed.completed && parsed.confidence < 0.9) {
            parsed.completed = false;
            parsed.status = "uncertain";
            parsed.explanation = "The visual reasoning model did not have enough confidence to confirm the requested delivery.";
          }
        } catch (error) {
          parsed = undefined;
          failure = `Visual completion assessment failed: ${error instanceof Error ? error.name : "unknown"}.`;
        } finally {
          screenshot = undefined;
        }
      } else {
        try {
          const local = await withTimeout(options.reasoning.chat({
            messages: [{ role: "user", content: prompt }],
            format: "json",
            schema: COMPLETION_DECISION_SCHEMA as unknown as Record<string, unknown>,
            options: { max_tokens: 320, temperature: 0 }
          }), verificationLimits.inferenceTimeoutMs, "Local task completion assessment");
          parsed = parseCompletionDecision(local.response, false);
          if (parsed.completed && (parsed.confidence < 0.9 || !parsed.quote || !page.text.toLowerCase().includes(parsed.quote.toLowerCase()))) {
            failure = "Local reasoning could not verify a sufficiently confident deliverable quote in current page text.";
            parsed = undefined;
          }
        } catch (error) {
          parsed = undefined;
          failure = `Local completion assessment failed: ${error instanceof Error ? error.name : "unknown"}.`;
        }
        if (parsed?.status === "uncertain" && !failure) {
          failure = `Local reasoning remained uncertain: ${parsed.explanation}`;
        }
        if ((!parsed || failure || parsed.status === "uncertain") && options.planner && externalModel) {
          try {
            const raw = await sidecar.planWithProvider(
              options.planner.provider,
              externalModel,
              [{ role: "user", content: prompt }],
              { endpoint: options.planner.endpoint, schema: COMPLETION_DECISION_SCHEMA as unknown as Record<string, unknown>, timeoutMs: externalReasoningTimeoutMs }
            );
            parsed = parseCompletionDecision(raw, false);
            assessor = "external_reasoning";
            failure = "";
            if (parsed.completed && (parsed.confidence < 0.9 || !parsed.quote || !page.text.toLowerCase().includes(parsed.quote.toLowerCase()))) {
              parsed.completed = false;
              parsed.status = "uncertain";
              parsed.explanation = "The external reasoning model could not verify a sufficiently confident deliverable quote in current page text.";
            }
          } catch (error) {
            parsed = undefined;
            failure = `Local and external completion assessment failed: ${error instanceof Error ? error.name : "unknown"}.`;
          }
        }
      }
      const latestGuidance = options.takeUserGuidance?.() ?? [];
      if (latestGuidance.length) {
        await incorporateUserGuidance(latestGuidance, "Aplique a orientação à tarefa existente e reobserve antes de decidir a conclusão.");
        return { stale: true, explanation: "User guidance invalidated the proposed completion." };
      }
      const activity = options.getHumanInteraction?.();
      const currentPage = await deps.browserManager!.evaluate<PageObservation>(TASK_OBSERVATION).catch(() => undefined);
      const currentTab = deps.browserManager!.getCurrentTabId?.();
      if (objectiveRevision !== objectiveRevisionAtStart ||
          (decision && decision.objectiveRevision !== objectiveRevisionAtStart) ||
          !currentPage || signature(currentPage) !== signature(page) ||
          !browserScopeIsCurrent(deps.browserManager, options.browserScope) ||
          (deps.browserManager!.getCurrentTabId && currentTab !== options.browserScope.tabId) ||
          Boolean(activity && activity.sequence !== activitySequence)) {
        return { stale: true, explanation: "Page, objective, tab, or human activity changed during completion reasoning." };
      }
      if (!parsed) return { stale: false, explanation: failure || "No reasoning model returned a valid completion assessment." };
      if (useVisual && (!parsed.evidence.includes("visual_after") || !screenshotFingerprint)) {
        parsed.completed = false;
        parsed.status = "uncertain";
        parsed.explanation = failure || "The requested image was not directly verified by a reasoning model.";
      }
      const evidence: SidecarTaskCompletionAssessment["evidence"] = [
        { generation, source: "page_observation", fingerprint: observationFingerprint }
      ];
      if (parsed.evidence.includes("visual_after") && screenshotFingerprint) {
        evidence.push({ generation, source: "visual_reasoning_model", fingerprint: screenshotFingerprint });
      }
      return {
        stale: false,
        explanation: parsed.explanation,
        assessment: {
          taskId: sidecarTaskId,
          objectiveRevision,
          actionId: proposalActionId,
          generation,
          observationFingerprint,
          completed: parsed.completed,
          status: parsed.status,
          assessor,
          evidence,
          quote: parsed.quote,
          explanation: parsed.explanation
        }
      };
    };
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
            { role: "user", content: `Goal: ${currentObjective}` }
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
        strategy = `${currentObjective}\nSuggested plan: ${parsed.steps.join("; ")}`;
        await sidecar.setTaskStrategy(sidecarTaskId, strategy);
      } catch (error) {
        traceAgentEvent({
          event: "planner-fallback-local",
          taskId: sidecarTaskId,
          reason: error instanceof Error ? error.name : "unknown"
        });
      }
    }
    const vision = new VisualGroundingTool();
    vision.setAgentPanelState(true, options.vision);
    let feedback = "";
    for (;;) {
      cancelled();
      deps.progress?.({ type: "phase", phase: "observation", round: step });
      const activityAtLoopStart = options.getHumanInteraction?.();
      if (activityAtLoopStart && activityAtLoopStart.sequence !== activitySequence) {
        if (pendingEffectCheck) pendingEffectCheck.interventionOrigin = activityAtLoopStart.origin;
        await sidecar.pauseTask(sidecarTaskId, "User interaction detected; waiting for the page to settle.");
        pendingIntervention = await waitForHumanQuiet(options, activityAtLoopStart, cancelled);
        activitySequence = pendingIntervention.sequence;
      }
      if (!(await ensureBrowserScope())) {
        throw new Error("Não foi possível restaurar o perfil e a aba associados à tarefa.");
      }
      if (pendingEffectCheck && verificationLimits.stabilizationWindowMs > 0) {
        const stabilized = await deps.browserManager.waitForStability?.({
          timeoutMs: verificationLimits.stabilizationWindowMs
        });
        pendingEffectCheck.stabilizationTimedOut = stabilized === false;
      }
      const marks = await deps.actionAgent.visualPerception.markInteractiveElements({
        renderMarkers: false
      });
      const page = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION);
      if (!page?.url) throw new Error("Não foi possível observar a aba ativa.");
      if (!browserScopeIsCurrent(deps.browserManager, options.browserScope)) {
        feedback = "The browser scope changed during observation; discard this snapshot and observe the task tab again.";
        continue;
      }
      const state = signature(page);
      const shouldReconcileGoal = Boolean(
        pendingEffectCheck || pendingIntervention || (lastObservedState && lastObservedState !== state)
      );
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
              el.editable !== undefined ? `editable=${el.editable}` : "",
              el.inputType === "password" ? "password" : "",
              el.readOnly ? "readonly" : "",
              el.disabled ? "disabled" : "",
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
      const observed = await sidecar.observeTask(sidecarTaskId, {
        ...options.browserScope,
        generation,
        url: page.url,
        title: page.title,
        pageText: page.text.slice(0, 5000),
        fields: page.fields.slice(0, 20).map((field) => ({
          ...field,
          name: field.name.slice(0, 32),
          value: field.type?.toLowerCase() === "password" ? "[redacted]" : field.value.slice(0, 64)
        })),
        nodes
      });
      if (pendingIntervention) {
        const effect = lastObservedState && lastObservedState !== state ? "changed" : "unchanged";
        await sidecar.recordTaskIntervention(sidecarTaskId, pendingIntervention.origin, effect);
        strategy = `${strategy}\n${observedActivityGuidance(pendingIntervention.origin, "A intervenção humana ocorreu antes da observação atual.", "A página mudou antes da observação atual, mas a origem não foi confirmada.")} Efeito observado: ${effect}. Preserve o estado atual, compare-o ao objetivo original e decida pela evidência disponível.`;
        await sidecar.setTaskStrategy(sidecarTaskId, strategy);
        pendingIntervention = null;
      }
      if (pendingEffectCheck) {
        deps.progress?.({ type: "phase", phase: "verification", round: step });
        const pending = pendingEffectCheck;
        let assessment: SidecarEffectAssessment;
        try {
          assessment = await assessEffect(
            pending,
            page,
            observed.generation,
            observed.observationFingerprint
          );
        } finally {
          // Images are one-shot assessment inputs and must never survive the assessment boundary.
          pending.beforeImageBase64 = undefined;
        }
        const guidanceDuringAssessment = options.takeUserGuidance?.() ?? [];
        if (guidanceDuringAssessment.length) {
          await incorporateUserGuidance(
            guidanceDuringAssessment,
            "Aplique a orientação à tarefa existente e reobserve antes de agir."
          );
          if (!pendingEffectCheck) {
            feedback = "The objective changed during effect assessment; the old assessment was invalidated.";
            continue;
          }
        }
        const activityAfterAssessment = options.getHumanInteraction?.();
        const pageAfterAssessment = await deps.browserManager.evaluate<PageObservation>(TASK_OBSERVATION).catch(() => undefined);
        const tabAfterAssessment = deps.browserManager.getCurrentTabId?.();
        const assessmentBecameStale =
          objectiveRevision !== pending.objectiveRevision ||
          assessment.afterGeneration !== observationGeneration ||
          !pageAfterAssessment ||
          signature(pageAfterAssessment) !== signature(page) ||
          !browserScopeIsCurrent(deps.browserManager, options.browserScope) ||
          (deps.browserManager.getCurrentTabId && tabAfterAssessment !== options.browserScope.tabId) ||
          Boolean(activityAfterAssessment && activityAfterAssessment.sequence !== activitySequence);
        if (assessmentBecameStale) {
          if (activityAfterAssessment && activityAfterAssessment.sequence !== activitySequence) {
            pending.interventionOrigin = activityAfterAssessment.origin;
          }
          pending.assessmentInvalidations = (pending.assessmentInvalidations ?? 0) + 1;
          pending.stabilizationTimedOut = true;
          traceAgentEvent({
            event: "effect-assessment-invalidated",
            taskId: pending.taskId,
            objectiveRevision: pending.objectiveRevision,
            actionId: pending.actionId,
            generation: observed.generation,
            invalidations: pending.assessmentInvalidations,
            reason: "observation_or_objective_changed_during_assessment"
          });
          if (pending.assessmentInvalidations < 2) {
            feedback = "The page, active tab, or objective changed during assessment. Discard the stale result and reobserve.";
            continue;
          }
          const invalidatedAssessment: SidecarEffectAssessment = {
            taskId: pending.taskId,
            objectiveRevision: pending.objectiveRevision,
            actionId: pending.actionId,
            beforeGeneration: pending.beforeGeneration,
            afterGeneration: observed.generation,
            effect: "uncertain",
            impact: "uncertain",
            evidence: [
              { generation: pending.beforeGeneration, source: "page_observation", fingerprint: pending.beforeFingerprint },
              { generation: observed.generation, source: "page_observation", fingerprint: observed.observationFingerprint }
            ],
            assessor: "runtime_invalidation",
            uncertainty: "The page or task changed repeatedly while reasoning was in progress; the model result was discarded and a fresh observation is required."
          };
          await sidecar.assessTaskEffect(invalidatedAssessment);
          pending.planStep.status = "failed";
          pendingEffectCheck.beforeImageBase64 = undefined;
          pendingEffectCheck = null;
          feedback = "Effect assessment remained stale after bounded retries; reobserve and continue without assuming success.";
          continue;
        }
        const rustState = await sidecar.assessTaskEffect(assessment);
        pending.planStep.successCriteria = pending.expectedOutcome;
        pending.planStep.status = assessment.effect === "confirmed" ? "completed" : "failed";
        feedback = JSON.stringify({
          action: pending.actionType,
          executionStatus: pending.executionStatus,
          effect: assessment.effect,
          impact: assessment.impact,
          assessor: assessment.assessor,
          uncertainty: assessment.uncertainty,
          beforeGeneration: assessment.beforeGeneration,
          afterGeneration: assessment.afterGeneration
        });
        if (
          assessment.effect !== "confirmed" ||
          assessment.impact !== "nonblocking"
        ) {
          const recovery = `The ${pending.actionType} command ${pending.executionStatus}, but its expected effect was ${assessment.effect} and task impact was ${assessment.impact}. Use the verified before/after evidence to identify what was wrong, learn a new testable hypothesis, and continue the original objective. Do not repeat the same action unless new evidence justifies it.`;
          strategy = strategyWithLatestRecoveryFeedback(strategy, recovery);
          await sidecar.setTaskStrategy(sidecarTaskId, strategy);
        }
      traceAgentEvent({
        event: "rust-effect-assessed",
        timestamp: Date.now(),
        taskId: sidecarTaskId,
        actionId: pending.actionId,
        objectiveRevision: pending.objectiveRevision,
          beforeGeneration: assessment.beforeGeneration,
          afterGeneration: assessment.afterGeneration,
          executionStatus: pending.executionStatus,
          effect: assessment.effect,
          impact: assessment.impact,
          assessor: assessment.assessor,
          taskStatus: rustState.status
        });
        pendingEffectCheck.beforeImageBase64 = undefined;
        pendingEffectCheck = null;
      }
      const goalAssessmentKey = `${objectiveRevision}:${observed.generation}:${observed.observationFingerprint}`;
      if (shouldReconcileGoal && goalAssessmentKey !== lastGoalAssessmentKey) {
        lastGoalAssessmentKey = goalAssessmentKey;
        deps.progress?.({ type: "phase", phase: "verification", round: step });
        const goal = await assessCompletionProposal(
          undefined,
          page,
          observed.generation,
          observed.observationFingerprint
        );
        if (goal.stale) {
          feedback = "A observação ou o objetivo mudou durante a reconciliação da entrega; descartei a avaliação e vou observar novamente.";
          continue;
        }
        if (!goal.assessment) {
          const recovery = `A entrega solicitada ainda não foi verificada (${goal.explanation}). Continue a partir do objetivo original e da observação atual; investigue ou escale antes de pedir ajuda.`;
          strategy = strategyWithLatestRecoveryFeedback(strategy, recovery);
          await sidecar.setTaskStrategy(sidecarTaskId, strategy);
          feedback = recovery;
          traceAgentEvent({
            event: "rust-task-goal-assessment-inconclusive",
            taskId: sidecarTaskId,
            objectiveRevision,
            generation: observed.generation,
            reason: "no_valid_current_assessment"
          });
        } else {
          try {
            const goalResult = await sidecar.assessTaskCompletion(goal.assessment);
            traceAgentEvent({
              event: "rust-task-completion-assessed",
              timestamp: Date.now(),
              taskId: sidecarTaskId,
              actionId: goal.assessment.actionId,
              objectiveRevision: goal.assessment.objectiveRevision,
              generation: goal.assessment.generation,
              completed: goalResult.completed,
              status: goalResult.status,
              assessor: goal.assessment.assessor,
              trigger: "proactive_goal_reconciliation"
            });
            if (goalResult.completed) {
              deps.progress?.({ type: "complete", execution, success: true, attempt: step + 1 });
              const quote = goal.assessment.quote?.trim();
              return result(
                true,
                `${goal.assessment.explanation}${quote ? `\nEvidência na página: ${quote}` : "\nEntrega confirmada pela avaliação visual do modelo de raciocínio."}`
              );
            }
            const recovery = `${goalResult.status === "uncertain" ? "A entrega permanece inconclusiva" : "A entrega solicitada ainda está pendente"}: ${goal.explanation} Reavalie qual passo seguro falta, execute-o e verifique o efeito; não repita uma ação no mesmo estado sem uma hipótese nova.`;
            strategy = strategyWithLatestRecoveryFeedback(strategy, recovery);
            await sidecar.setTaskStrategy(sidecarTaskId, strategy);
            feedback = recovery;
          } catch (error) {
            const recovery = `A reconciliação do objetivo não foi aceita pelo runtime (${error instanceof Error ? error.name : "falha de protocolo"}). Mantenha a tarefa pendente, reobserve e continue por uma próxima ação fundamentada; não considere a entrega concluída.`;
            strategy = strategyWithLatestRecoveryFeedback(strategy, recovery);
            await sidecar.setTaskStrategy(sidecarTaskId, strategy);
            feedback = recovery;
            traceAgentEvent({
              event: "rust-task-goal-assessment-rejected",
              taskId: sidecarTaskId,
              objectiveRevision,
              generation: observed.generation,
              reason: error instanceof Error ? error.name : "unknown"
            });
          }
        }
      }
      lastObservedState = state;
      if (step >= actionBudget && actionBudget < hardActionBudget) {
        traceAgentEvent({
          event: "soft-action-budget-review",
          taskId: sidecarTaskId,
          actionCount: step,
          verifiedCompletedSteps: plan.filter((item) => item.status === "completed").length,
          lastEffect: feedback
        });
        deps.progress?.({ type: "phase", phase: "recovery", round: step });
        strategy = strategyWithLatestRecoveryFeedback(
          strategy,
          `Soft action budget ${actionBudget} reached. Review verified progress and continue the original task with a grounded new strategy; this is a review point, not a reason to ask the user for help.`
        );
        await sidecar.setTaskStrategy(sidecarTaskId, strategy);
        actionBudget = Math.min(hardActionBudget, actionBudget + softActionBudget);
      }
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
      const guidanceBeforePlanning = options.takeUserGuidance?.() ?? [];
      if (guidanceBeforePlanning.length) {
        await incorporateUserGuidance(guidanceBeforePlanning, "Aplique-a à tarefa existente e reavalie a observação atual.");
        feedback = "User guidance incorporated into the active task.";
        continue;
      }
      const activityBeforePlanning = options.getHumanInteraction?.();
      if (activityBeforePlanning && activityBeforePlanning.sequence !== activitySequence) {
        await sidecar.pauseTask(sidecarTaskId, "User interaction detected before planning; reconciling the current page.");
        pendingIntervention = await waitForHumanQuiet(options, activityBeforePlanning, cancelled);
        activitySequence = pendingIntervention.sequence;
        strategy = `${strategy}\nAtividade detectada na aba. Aguarde o estado estabilizar, preserve as alterações e reavalie o objetivo usando a observação atual.`;
        await sidecar.setTaskStrategy(sidecarTaskId, strategy);
        continue;
      }
      deps.progress?.({ type: "phase", phase: "planning", round: step });
      let decision: SidecarTaskDecision;
      try {
        const actionModel = options.actionPlannerModel ?? options.plannerModel;
        const actionPlanner: SidecarActionPlanner | undefined =
          options.planner && actionModel
            ? {
                ...options.planner,
                model: actionModel,
                ...(options.plannerModel && options.plannerModel !== actionModel
                  ? { recoveryModel: options.plannerModel }
                  : {})
              }
            : undefined;
        decision = await sidecar.nextTaskAction(
          sidecarTaskId,
          options.browserScope,
          actionPlanner,
          TASK_ACTION_PLANNING_TIMEOUT_MS
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes("duplicate_spa_activation:")) throw error;

        const recovery = `The previous ${message}. Re-observe the current page and continue the current user objective: ${currentObjective}. Use the current controls; do not repeat that link, tab, or menu click. If the current page already satisfies the requested result, finish with an exact quote from the page.`;
        strategy = `${strategy}\n${recovery}`;
        await sidecar.setTaskStrategy(sidecarTaskId, strategy);
        feedback = recovery;
        traceAgentEvent({
          event: "rust-action-replanned-after-duplicate",
          taskId: sidecarTaskId,
          generation,
          reason: "duplicate_spa_activation"
        });
        continue;
      }
      cancelled();
      if (decision.kind === "suspended") {
        const reason = decision.state.suspension_reason ?? "resource_unavailable";
        const explanation = `A tarefa foi suspensa no limite global de ações (${decision.state.step_count}). O checkpoint permanece disponível nesta sessão; envie “continuar” para retomar do mesmo objetivo e orçamento acumulado.`;
        traceAgentEvent({
          event: "agent-task-suspended",
          taskId: sidecarTaskId,
          objectiveRevision,
          stepCount: decision.state.step_count,
          reason
        });
        deps.progress?.({
          type: "suspended",
          taskId: sidecarTaskId,
          objective: currentObjective,
          strategy,
          objectiveRevision,
          stepCount: decision.state.step_count,
          reason
        });
        return result(false, explanation, "suspended");
      }
      if (decision.kind === "help") {
        deps.progress?.({ type: "waitingForHelp", message: decision.message });
        const support = await waitForUserSupport(options, activitySequence, cancelled);
        if (support.kind === "guidance") {
          await incorporateUserGuidance(support.messages, "Aplique-a à tarefa existente e reavalie a página observada.");
        } else {
          pendingIntervention = support.snapshot;
          activitySequence = support.snapshot.sequence;
          strategy = `${strategy}\n${observedActivityGuidance(support.snapshot.origin, "O usuário interveio enquanto a tarefa aguardava ajuda. Preserve as alterações feitas, reobserve e continue do objetivo original sem supor que a etapa foi concluída.", "A página mudou enquanto a tarefa aguardava ajuda, mas a origem não foi confirmada como humana. Reobserve e continue do objetivo original sem supor que a etapa foi concluída.")}`;
          await sidecar.setTaskStrategy(sidecarTaskId, strategy);
        }
        continue;
      }
      const guidanceAfterPlanning = options.takeUserGuidance?.() ?? [];
      if (guidanceAfterPlanning.length) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          decision.generation,
          decision.action.actionId,
          "User guidance arrived while the action was being planned"
        );
        await incorporateUserGuidance(guidanceAfterPlanning, "Aplique-a à tarefa existente antes de agir.");
        feedback = "A planned action was discarded because new user guidance arrived.";
        continue;
      }
      const activityAfterPlanning = options.getHumanInteraction?.();
      if (activityAfterPlanning && activityAfterPlanning.sequence !== activitySequence) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          decision.generation,
          decision.action.actionId,
          "Human interaction invalidated the planned action"
        );
        await sidecar.pauseTask(sidecarTaskId, "Human interaction invalidated the planned action.");
        pendingIntervention = await waitForHumanQuiet(options, activityAfterPlanning, cancelled);
        activitySequence = pendingIntervention.sequence;
        strategy = `${strategy}\n${observedActivityGuidance(activityAfterPlanning.origin, "Atividade humana observada durante o planejamento.", "A página mudou durante o planejamento, mas a origem da mudança não foi identificada.")} Preserve as mudanças existentes e reavalie a tarefa desde o estado atual.`;
        await sidecar.setTaskStrategy(sidecarTaskId, strategy);
        continue;
      }
      if (
        decision.profileId !== options.browserScope.profileId ||
        decision.tabId !== options.browserScope.tabId
      ) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          decision.generation,
          decision.action.actionId,
          "Action response is bound to a different browser profile or tab"
        ).catch(() => undefined);
        feedback = "The stale action referenced another browser scope; discard it and observe the active task scope again.";
        traceAgentEvent({ event: "stale-action-discarded", taskId: sidecarTaskId, generation: decision.generation, reason: "browser_scope_mismatch" });
        continue;
      }
      const action = decision.action;
      if (decision.generation !== generation || decision.objectiveRevision !== objectiveRevision) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          decision.generation,
          action.actionId,
          "Action response was created for an obsolete page or objective revision"
        ).catch(() => undefined);
        feedback = "The planned action belongs to an obsolete observation or objective. Reobserve and replan the current task.";
        traceAgentEvent({
          event: "stale-action-discarded",
          taskId: sidecarTaskId,
          generation: decision.generation,
          currentGeneration: generation,
          objectiveRevision: decision.objectiveRevision,
          currentObjectiveRevision: objectiveRevision,
          reason: "stale_generation_or_objective_revision"
        });
        continue;
      }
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
      if (!browserScopeIsCurrent(deps.browserManager, options.browserScope) ||
          (deps.browserManager?.getCurrentTabId && attachedTabId !== options.browserScope.tabId)) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          generation,
          action.actionId,
          "Browser tab changed before action execution"
        );
        feedback = "The browser profile or tab changed before dispatch; discard this action and reobserve the task scope.";
        continue;
      }
      traceAgentEvent({
        event: "rust-action-selected",
        taskId: sidecarTaskId,
        generation,
        action: {
          actionId: action.actionId,
          actionType: action.actionType,
          effectDependency: action.effectDependency,
          targetId: action.targetId,
          x: action.x,
          y: action.y
        },
        risk: decision.risk,
        permission: decision.permission,
        latencyMs: decision.latencyMs
      });
      if (action.actionType === "finish") {
        const completion = await assessCompletionProposal(
          decision,
          page,
          generation,
          decision.observationFingerprint
        );
        if (completion.stale) {
          feedback = "A proposta de conclusão ficou obsoleta; observe o estado atual e continue a tarefa antes de avaliar novamente.";
          continue;
        }
        if (!completion.assessment) {
          const recovery = `A proposta de conclusão não foi confirmada: ${completion.explanation} Reavalie a entrega solicitada e execute a próxima etapa segura e fundamentada; não peça ajuda enquanto ainda houver uma ação útil.`;
          strategy = strategyWithLatestRecoveryFeedback(strategy, recovery);
          await sidecar.setTaskStrategy(sidecarTaskId, strategy);
          feedback = recovery;
          continue;
        }
        const completionResult = await sidecar.assessTaskCompletion(completion.assessment);
        traceAgentEvent({
          event: "rust-task-completion-assessed",
          timestamp: Date.now(),
          taskId: sidecarTaskId,
          actionId: action.actionId,
          objectiveRevision: completion.assessment.objectiveRevision,
          generation: completion.assessment.generation,
          completed: completionResult.completed,
          assessor: completion.assessment.assessor
        });
        if (completionResult.completed) {
          const quote = completion.assessment.quote;
          deps.progress?.({ type: "complete", execution, success: true, attempt: step + 1 });
          return result(
            true,
            `${action.thought || "Tarefa concluída."}${quote ? `\nEvidência na página: ${quote}` : "\nEntrega confirmada por avaliação visual do modelo de raciocínio."}`
          );
        }
        const recovery = `A avaliação final não encontrou a entrega solicitada: ${completion.explanation} Identifique o próximo passo que falta a partir da observação atual, execute-o e verifique seu efeito antes de avaliar a conclusão novamente.`;
        strategy = strategyWithLatestRecoveryFeedback(strategy, recovery);
        await sidecar.setTaskStrategy(sidecarTaskId, strategy);
        feedback = recovery;
        continue;
      }
      if (action.actionType === "wait") {
        const beforeVisual = await capturePreActionFrame(page);
        cancelled();
        await new Promise((resolve) => setTimeout(resolve, 500));
        step += 1;
        const item: PlanStep = {
          id: String(plan.length + 1),
          description: action.thought || action.actionType,
          action: "wait",
          status: "in_progress",
          successCriteria: decision.expectedOutcome || action.thought || "Observed effect after waiting"
        };
        plan.push(item);
        feedback = "Wait command completed operationally; inspect a fresh page observation to assess its expected effect.";
        await sidecar.recordTaskActionResult(
          sidecarTaskId,
          generation,
          action,
          feedback,
          page.url,
          true,
          "succeeded"
        );
        pendingEffectCheck = {
          planStep: item,
          taskId: sidecarTaskId,
          actionId: action.actionId,
          actionType: action.actionType,
          objectiveRevision: decision.objectiveRevision,
          beforeGeneration: generation,
          beforeFingerprint: decision.observationFingerprint,
          expectedOutcome: decision.expectedOutcome || action.thought || "A fresh observation becomes available after waiting.",
          executionStatus: "succeeded",
          before: page,
          beforeImageBase64: beforeVisual?.imageBase64,
          beforeImageFingerprint: beforeVisual?.fingerprint
        };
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
      const targetProblem = textTargetProblem(action, marks);
      if (targetProblem) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          generation,
          action.actionId,
          "Text action target is not an editable control in the current observation"
        );
        const recovery = `The proposed text action was rejected before execution: ${targetProblem} Reassess the current controls and choose a compatible action.`;
        await sidecar.setTaskStrategy(
          sidecarTaskId,
          strategyWithLatestRecoveryFeedback(strategy, recovery)
        );
        feedback = recovery;
        traceAgentEvent({
          event: "rust-action-replanned-incompatible-target",
          taskId: sidecarTaskId,
          generation,
          actionType: action.actionType,
          targetId: action.targetId
        });
        continue;
      }
      const usedVisualGrounding = action.actionType === "visual_ground";
      let groundedPoint: { x: number; y: number } | undefined;
      if (usedVisualGrounding) {
        const point = await vision.groundElement(
          {
            Page: {
              captureScreenshot: async () => ({
                data: (await deps.browserManager!.captureScreenshot?.(options.browserScope.tabId)) ?? ""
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
          ? `PRIORITY: The visual click at (${lastVisualGrounding!.x}, ${lastVisualGrounding!.y}) has already executed successfully. Do not click it again or reuse its coordinates. User goal: ${currentObjective}. Current page text: ${JSON.stringify(currentText)}. Decide from the current page evidence. If it confirms the goal, return finish now with an exact quote; otherwise choose a different next action.`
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
              tabId: options.browserScope.tabId,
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
          : { currentUrl: page.url, tabId: options.browserScope.tabId };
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
        let guidanceDuringApproval: string[] = [];
        let humanActivityDuringApproval: { sequence: number; lastAt: number; origin: "human" | "unknown" } | null = null;
        while (!authorization) {
          if (deps.isCancelled?.()) {
            approvalController.abort("A tarefa foi cancelada pelo usuário.");
            await approvalPromise;
            cancelled();
          }
          cancelled();
          guidanceDuringApproval = options.takeUserGuidance?.() ?? [];
          if (guidanceDuringApproval.length) {
            approvalController.abort("Nova orientação do usuário invalidou a ação pendente.");
            await approvalPromise;
            break;
          }
          const interaction = options.getHumanInteraction?.();
          if (interaction && interaction.sequence !== activitySequence) {
            humanActivityDuringApproval = interaction;
            approvalController.abort("Intervenção humana detectada enquanto a ação aguardava autorização.");
            await approvalPromise;
            break;
          }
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
        if (guidanceDuringApproval.length) {
          await sidecar.discardTaskAction(
            sidecarTaskId,
            generation,
            action.actionId,
            "User guidance arrived while authorization was pending"
          );
          await incorporateUserGuidance(guidanceDuringApproval, "Aplique-a à tarefa existente antes de agir.");
          continue;
        }
        if (humanActivityDuringApproval) {
          await sidecar.discardTaskAction(
            sidecarTaskId,
            generation,
            action.actionId,
            "Human intervention invalidated the action awaiting authorization"
          );
          await sidecar.pauseTask(sidecarTaskId, "Human intervention arrived while authorization was pending.");
          pendingIntervention = await waitForHumanQuiet(options, humanActivityDuringApproval, cancelled);
          activitySequence = pendingIntervention.sequence;
          strategy = `${strategy}\n${observedActivityGuidance(humanActivityDuringApproval.origin, "O usuário interveio enquanto a ação aguardava autorização.", "A página mudou enquanto a ação aguardava autorização, mas a origem não foi confirmada como humana.")} Preserve o estado atual, reobserve e retome o objetivo a partir das evidências presentes.`;
          await sidecar.setTaskStrategy(sidecarTaskId, strategy);
          continue;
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
      const activityBeforeExecution = options.getHumanInteraction?.();
      const guidanceBeforeExecution = options.takeUserGuidance?.() ?? [];
        if (guidanceBeforeExecution.length || (activityBeforeExecution && activityBeforeExecution.sequence !== activitySequence)) {
        await sidecar.discardTaskAction(
          sidecarTaskId,
          generation,
          action.actionId,
          "The page or task instructions changed immediately before execution"
          );
          if (guidanceBeforeExecution.length) {
            await incorporateUserGuidance(guidanceBeforeExecution, "Aplique-a à tarefa existente antes de agir.");
        } else if (activityBeforeExecution) {
          await sidecar.pauseTask(sidecarTaskId, "Human activity changed the page before action execution.");
          pendingIntervention = await waitForHumanQuiet(options, activityBeforeExecution, cancelled);
          activitySequence = pendingIntervention.sequence;
          strategy = `${strategy}\n${observedActivityGuidance(activityBeforeExecution.origin, "A atividade humana alterou o estado antes da ação.", "A página mudou antes da ação, mas a origem da mudança não foi identificada.")} Preserve o estado atual e reavalie a página.`;
          await sidecar.setTaskStrategy(sidecarTaskId, strategy);
        }
        continue;
      }
      const item: PlanStep = {
        id: String(plan.length + 1),
        description: action.thought || action.actionType,
        action: command.type,
        status: "in_progress",
        successCriteria: "Resultado observado na página"
      };
      plan.push(item);
      const beforeVisual = await capturePreActionFrame(page);
      cancelled();
      if (!(await ensureBrowserScope())) {
        await sidecar.discardTaskAction(sidecarTaskId, generation, action.actionId, "Browser profile or tab changed before action dispatch");
        feedback = "Browser scope changed before dispatch. Reattach and observe the requested tab before planning again.";
        continue;
      }
      const executionDeps: AssistantExecutionDeps = { ...deps, authorizeCommand: undefined };
      pendingBrowserAction = {
        actionId: action.actionId,
        actionType: action.actionType,
        generation
      };
      const endAgentAction = options.beginAgentAction?.();
      let summaries: CommandExecutionSummary[];
      try {
        summaries = await executeCommands([command], executionDeps, step + 1);
      } finally {
        endAgentAction?.();
      }
      step += 1;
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
      const executionStatus: PendingEffectCheck["executionStatus"] = summaries.length !== 1
        ? "unknown"
        : summaries[0].result !== "success"
          ? "failed"
          : "succeeded";
      const successful = executionStatus === "succeeded";
      feedback = JSON.stringify({
        action: action.actionType,
        executionStatus,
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
        successful,
        executionStatus
      );
      pendingBrowserAction = null;
      lastObservedState = signature(after);
      traceAgentEvent({
        event: "rust-task-step",
        taskId: sidecarTaskId,
        state: { status: rustState.status, step_count: rustState.step_count },
        outcome: {
          actionType: action.actionType,
          generation,
          executionStatus,
          pageChanged: changed
        }
      });
      item.status = "in_progress";
      item.successCriteria = decision.expectedOutcome || action.thought || "Confirm the expected effect from a fresh observation";
      pendingEffectCheck = {
        planStep: item,
        taskId: sidecarTaskId,
        actionId: action.actionId,
        actionType: action.actionType,
        objectiveRevision: decision.objectiveRevision,
        beforeGeneration: generation,
        beforeFingerprint: decision.observationFingerprint,
        expectedOutcome: decision.expectedOutcome || action.thought || "The expected consequence of the selected browser action",
        executionStatus,
        before: page,
        beforeImageBase64: beforeVisual?.imageBase64,
        beforeImageFingerprint: beforeVisual?.fingerprint
      };
      if (rustState.status === "Failed") {
        throw new Error(rustState.error_message || "A tarefa atingiu seu limite operacional.");
      }
      if (!successful) {
        const reportedExecutionFailure =
          summaries[0]?.result === "error" ||
          summaries[0]?.result === "denied" ||
          summaries[0]?.verification?.outcome === "failed";
        const recovery = actionFailureGuidance(
          action,
          reportedExecutionFailure
            ? summaries[0]?.error || summaries[0]?.verification?.detail
            : undefined
        );
        await sidecar.setTaskStrategy(
          sidecarTaskId,
          strategyWithLatestRecoveryFeedback(strategy, recovery)
        );
        traceAgentEvent({
          event: "rust-action-feedback-recorded",
          taskId: sidecarTaskId,
          generation,
          actionType: action.actionType,
          targetId: action.targetId,
          reason: "no_observed_effect_or_execution_failure"
        });
      }
    }
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);
    const sidecarFailed =
      options.sidecar?.status.state === "error" ||
      /sidecar (?:exited|is not running)|request timed out: agent_action_result/i.test(message);
    if (pendingBrowserAction && sidecarFailed) {
      traceAgentEvent({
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
    traceAgentEvent({
      event: "rust-task-stopped",
      taskId: sidecarTaskId,
      reason: /cancel|abort/i.test(message) ? "cancelled" : "failed",
      state: finalState ? { status: finalState.status, step_count: finalState.step_count } : null
    });
    return result(false, message);
  } finally {
    if (pendingEffectCheck) pendingEffectCheck.beforeImageBase64 = undefined;
    pendingEffectCheck = null;
    void deps.actionAgent?.setCursorLoading?.(false);
    void deps.actionAgent?.scheduleCursorDismissal?.(1000);
  }
}

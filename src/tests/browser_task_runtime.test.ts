import { describe, it, expect, vi } from "vitest";
import { runBrowserTask, TASK_OBSERVATION } from "../core/browser_task_runtime";
import { RustSidecarClient } from "../core/rust_sidecar_client";
import { evaluatePermission, PermissionManager } from "../agents/agent_permissions";
import type { AssistantExecutionDeps } from "../ai/assistant_response";

function setup(actions: Record<string, unknown>[]) {
  let text = "Hospedagens Passagens";
  let url = "https://example.com";
  let fields: Array<Record<string, any>> = [];
  let marks: Array<Record<string, any>> = [];
  let generation = 0;
  let attachedTabId = "tab-test";
  const element = {
    id: 10,
    text: "Passagens",
    tagName: "A",
    role: "link",
    rect: { x: 1, y: 1, width: 60, height: 20 },
    center: { x: 31, y: 11 }
  };
  const page = () => ({
    url,
    title: "Flights",
    text,
    fields,
    width: 1000,
    height: 800,
    scrollY: 0,
    scrollHeight: 800
  });
  const execute = vi.fn(async () => {
    text = "Busca de voos";
  });
  const reasoning = {
    chat: vi.fn(async () => ({ response: JSON.stringify(actions.shift()) })),
    generate: vi.fn(),
    listModels: vi.fn()
  };
  const taskState: {
    task_id: string;
    status: string;
    step_count: number;
    active_url: string;
    last_action: unknown;
    error_message: string | null;
  } = {
    task_id: "task-test",
    status: "Planning",
    step_count: 0,
    active_url: "",
    last_action: null,
    error_message: null
  };
  const sidecar = {
    status: {
      state: "ready",
      capabilities: ["agent.action-loop", "providers.macro-planning", "providers.action-planning"]
    },
    classifyInstruction: vi.fn(async (instruction: string) =>
      instruction.includes("pesquise") ? "complex_cloud_escalation" : "direct_local_action"
    ),
    startTask: vi.fn(async (_id: string, instruction: string) => ({
      route: instruction.includes("pesquise") ? "complex_cloud_escalation" : "direct_local_action",
      state: taskState
    })),
    setTaskStrategy: vi.fn(async () => undefined),
    planWithProvider: vi.fn(async () => JSON.stringify({ steps: ["Open the flight page"] })),
    observeTask: vi.fn(async (_taskId: string, observation: any) => {
      generation = observation.generation;
      return { generation, acceptedNodes: observation.nodes.length };
    }),
    nextTaskAction: vi.fn(async () => {
      const action = actions.shift();
      if (!action) throw new Error("No action in fixture");
      const parsed = typeof action === "string" ? JSON.parse(action) : action;
      if (parsed.action === "invalid") throw new Error("Target absent from current observation");
      if (
        parsed.action === "finish" &&
        !text.toLowerCase().includes(String(parsed.value).toLowerCase())
      )
        throw new Error("completion quote did not match current page evidence");
      return {
        action: {
          actionId: `action-${generation}`,
          actionType: parsed.action,
          targetId: parsed.target_id ?? undefined,
          x: parsed.x ?? undefined,
          y: parsed.y ?? undefined,
          value: parsed.value ?? undefined,
          thought: parsed.thought
        },
        profileId: "profile-test",
        tabId: "tab-test",
        pageOrigin: "https://example.com",
        observedAtMs: Date.now(),
        observationFingerprint: "a".repeat(64),
        generation,
        latencyMs: 1,
        risk: parsed.risk ?? "reversible",
        permission: parsed.permission ?? "allow"
      };
    }),
    resolveTaskActionPermission: vi.fn(
      async (_taskId: string, _generation: number, _actionId: string, approved: boolean) => {
        if (!approved) taskState.status = "Failed";
        else taskState.status = "Executing";
        return taskState;
      }
    ),
    discardTaskAction: vi.fn(async () => {
      taskState.status = "Planning";
      return taskState;
    }),
    recordTaskActionResult: vi.fn(
      async (
        _taskId: string,
        _generation: number,
        _action: any,
        _summary: string,
        _url: string,
        success: boolean
      ) => {
        taskState.step_count++;
        taskState.status = success ? "Planning" : "Failed";
        return taskState;
      }
    ),
    cancelTask: vi.fn(async (_taskId: string, reason?: string) => {
      taskState.status = "Failed";
      taskState.error_message = reason ?? null;
      return taskState;
    }),
    getTaskState: vi.fn(async () => taskState)
  } as unknown as RustSidecarClient;
  const deps: AssistantExecutionDeps = {
    log: vi.fn(),
    navigationTimeoutMs: 0,
    actionAgent: {
      execute,
      interpret: vi.fn(),
      visualPerception: {
        markInteractiveElements: async () => (marks.length ? marks : [element]),
        getElementById: (id: number) =>
          marks.find((mark) => mark.id === id) ?? (id === element.id ? element : undefined)
      } as any
    },
    browserManager: {
      getCurrentTabId: () => attachedTabId,
      evaluate: vi.fn(async (expression) => {
        if (expression === TASK_OBSERVATION) return page();
        if (expression === "window.location.href") return page().url;
        if (expression === "document.readyState") return "complete";
        return { nodeCount: text.length, bodyText: text, bodyTextLength: text.length };
      }) as any
    },
    authorizeCommand: async (command, context) => ({
      allowed: evaluatePermission(command, [], context).decision === "allow"
    }),
    requestApproval: async () => ({ approved: true })
  };
  return {
    sidecar,
    execute,
    reasoning,
    deps,
    element,
    taskState,
    setPage: (nextText: string, nextFields = fields) => {
      text = nextText;
      fields = nextFields;
    },
    setMarks: (nextMarks: Array<Record<string, any>>) => {
      marks = nextMarks;
    },
    navigate: (nextUrl: string) => {
      url = nextUrl;
    },
    setAttachedTab: (tabId: string) => {
      attachedTabId = tabId;
    }
  };
}
const click = { action: "click", thought: "Abrir Passagens", target_id: 10, value: null };
const finish = {
  action: "finish",
  thought: "Formulário de voos aberto",
  target_id: null,
  value: "Busca de voos"
};

describe("Rust sidecar browser task integration", () => {
  it("passes explicit deny and allow rules to the Rust task owner", async () => {
    const { sidecar, deps } = setup([finish]);
    const permissionRules = [
      { actionType: "click", host: "example.com", decision: "deny" as const, reason: "site policy" }
    ];
    await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar,
      permissionRules
    });
    expect(sidecar.startTask).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      false,
      "profile-test",
      "tab-test",
      "direct_local_action",
      40,
      permissionRules
    );
  });

  it("never calls the browser executor when Rust rejects an action by policy", async () => {
    const { sidecar, deps, execute } = setup([click]);
    (sidecar.nextTaskAction as any).mockRejectedValueOnce(
      new Error("permission_denied: site policy")
    );
    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar,
      permissionRules: [
        { actionType: "click", host: "example.com", decision: "deny", reason: "site policy" }
      ]
    });
    expect(result.success).toBe(false);
    expect(result.reply).toContain("permission_denied");
    expect(execute).not.toHaveBeenCalled();
  });

  it("re-observes and replans after Rust rejects a duplicate SPA activation", async () => {
    const { sidecar, deps, execute } = setup([click, finish]);
    (sidecar.nextTaskAction as any).mockRejectedValueOnce(
      new Error("invalid_action: duplicate_spa_activation: the same link already changed the page")
    );

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Pesquise por passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect(sidecar.setTaskStrategy).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("continue the original user task: Pesquise por passagens")
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("does not mark a dispatched click complete when the page shows no effect", async () => {
    const { sidecar, deps, execute } = setup([click, finish]);
    execute.mockImplementation(async () => undefined);

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Pesquise por passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(false);
    expect(result.parsed?.plan?.[0].status).toBe("failed");
    expect(sidecar.recordTaskActionResult).toHaveBeenCalledWith(
      expect.any(String),
      1,
      expect.any(Object),
      expect.stringContaining('"successful":false'),
      "https://example.com",
      false
    );
  });

  it("sends fresh observations to Rust and executes only the returned action", async () => {
    const { sidecar, deps, execute, taskState } = setup([click, finish]);
    const res = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });
    expect(res.success).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith({ type: "clickId", data: { id: 10 } });
    expect(sidecar.observeTask).toHaveBeenCalledTimes(2);
    expect(sidecar.recordTaskActionResult).toHaveBeenCalledTimes(1);
    expect(taskState.step_count).toBe(1);
  });
  it("keeps model-provided values and thoughts out of action telemetry", async () => {
    const privateValue = "private-password-value";
    const privateThought = "use the private customer credential";
    const { deps, sidecar } = setup([
      {
        action: "click",
        thought: privateThought,
        target_id: 10,
        value: privateValue,
        permission: "ask",
        risk: "sensitive"
      },
      finish
    ]);

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Complete the form",
      reasoning: {} as any,
      deps,
      sidecar
    });
    const serializedLogs = JSON.stringify((deps.log as any).mock.calls);

    expect(result.success, result.reply).toBe(true);
    expect(serializedLogs).not.toContain(privateValue);
    expect(serializedLogs).not.toContain(privateThought);
    expect(serializedLogs).toContain("sensitive");
    expect(serializedLogs).toContain("generation");
    expect(serializedLogs).toContain("task-");
  });
  it("does not retry an action denied by the user", async () => {
    const { sidecar, deps, execute } = setup([
      { ...click, permission: "ask", risk: "mutating" },
      click
    ]);
    deps.requestApproval = async () => ({ approved: false, reason: "Recusado pelo usuário" });
    const res = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });
    expect(res.success).toBe(false);
    expect(res.reply).toContain("Recusado");
    expect(execute).not.toHaveBeenCalled();
    expect(sidecar.nextTaskAction).toHaveBeenCalledTimes(1);
  });
  it("shows an expired consent as a terminal failure without retrying the action", async () => {
    const { sidecar, deps, execute } = setup([
      { ...click, permission: "ask", risk: "mutating" },
      click
    ]);
    const permissionManager = new PermissionManager({
      timeoutMs: 10,
      onRequest: () => undefined
    });
    deps.requestApproval = async (command, context, metadata) => {
      const approved = await permissionManager.request(command, context, metadata);
      return { approved, reason: approved ? undefined : "Ação rejeitada ou confirmação expirada." };
    };

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(false);
    expect(result.reply).toContain("expirada");
    expect(sidecar.resolveTaskActionPermission).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      false,
      "Ação rejeitada ou confirmação expirada."
    );
    expect(sidecar.nextTaskAction).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();
  });
  it("cancels pending consent and discards its action when navigation changes the page", async () => {
    const { sidecar, deps, execute, navigate } = setup([
      { ...click, permission: "ask", risk: "mutating" },
      { ...finish, value: "Hospedagens Passagens" }
    ]);
    let observedSignal: AbortSignal | undefined;
    deps.requestApproval = vi.fn(
      (_command, _context, metadata) =>
        new Promise((resolve) => {
          observedSignal = metadata?.signal;
          observedSignal?.addEventListener(
            "abort",
            () => resolve({ approved: false, reason: "Página alterada." }),
            { once: true }
          );
          navigate("https://example.com/next");
        })
    );

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect(observedSignal?.aborted).toBe(true);
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "Page changed while permission was pending"
    );
    expect(sidecar.resolveTaskActionPermission).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });
  it("closes a pending consent prompt when the user cancels the task", async () => {
    const { sidecar, deps, execute } = setup([{ ...click, permission: "ask", risk: "mutating" }]);
    let cancelled = false;
    let observedSignal: AbortSignal | undefined;
    deps.isCancelled = () => cancelled;
    deps.requestApproval = vi.fn((_command, _context, metadata) => {
      observedSignal = metadata?.signal;
      cancelled = true;
      return new Promise((resolve) =>
        observedSignal?.addEventListener("abort", () => resolve({ approved: false }), {
          once: true
        })
      );
    });

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(false);
    expect(result.reply).toContain("cancelada");
    expect(observedSignal?.aborted).toBe(true);
    expect(sidecar.cancelTask).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();
  });
  it("gets consent from the UI only when Rust classifies an action as ask", async () => {
    const action = { ...click, permission: "ask", risk: "mutating" };
    const { sidecar, deps, execute } = setup([action]);
    deps.requestApproval = vi.fn(async () => ({ approved: true }));
    const res = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });
    expect(res.success).toBe(false); // one action then no finishing action
    expect(deps.requestApproval).toHaveBeenCalledTimes(1);
    expect(sidecar.resolveTaskActionPermission).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      true,
      undefined
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("grounds each visual action from a fresh frame and keeps screenshots out of reasoning observations", async () => {
    const frames = ["frame-1-base64", "frame-2-base64"];
    let frameIndex = 0;
    const { sidecar, deps, execute, setPage } = setup([
      { action: "visual_ground", thought: "Locate first control", value: "First button" },
      { action: "visual_ground", thought: "Locate second control", value: "Second button" },
      finish
    ]);
    let visualStep = 0;
    execute.mockImplementation(async () => {
      setPage(`Visual interaction ${++visualStep}: Busca de voos`);
    });
    (deps.browserManager as any).captureScreenshot = vi.fn(async () => frames[frameIndex++]);
    const vision = {
      analyzeImage: vi
        .fn()
        .mockResolvedValueOnce({ response: "[0.1,0.2]" })
        .mockResolvedValueOnce({ response: "[0.8,0.9]" }),
      chat: vi.fn(),
      generate: vi.fn(),
      listModels: vi.fn()
    };

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      vision: vision as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect((deps.browserManager as any).captureScreenshot).toHaveBeenCalledTimes(2);
    expect(vision.analyzeImage).toHaveBeenNthCalledWith(
      1,
      "frame-1-base64",
      expect.stringContaining("First button"),
      "showui-2b:grounding"
    );
    expect(vision.analyzeImage).toHaveBeenNthCalledWith(
      2,
      "frame-2-base64",
      expect.stringContaining("Second button"),
      "showui-2b:grounding"
    );
    expect(execute).toHaveBeenNthCalledWith(1, { type: "click", data: { x: 100, y: 160 } });
    expect(execute).toHaveBeenNthCalledWith(2, { type: "click", data: { x: 800, y: 720 } });
    for (const [, observation] of (sidecar.observeTask as any).mock.calls) {
      expect(JSON.stringify(observation)).not.toContain("frame-");
    }
    for (const [, , action] of (sidecar.recordTaskActionResult as any).mock.calls) {
      expect(action).not.toHaveProperty("image_base64");
    }
  });
  it("does not repeat a grounded coordinate after the page confirms the visual click", async () => {
    const { sidecar, deps, execute, setPage } = setup([
      { action: "visual_ground", thought: "Find the canvas target", value: "red rectangle" },
      { action: "click", thought: "Click the same coordinates again", x: 100, y: 160 },
      { ...finish, value: "Visual target activated." }
    ]);
    execute.mockImplementationOnce(async () => {
      setPage("Visual target activated.");
    });
    (deps.browserManager as any).captureScreenshot = vi.fn(async () => "fresh-frame");
    const vision = {
      analyzeImage: vi.fn(async () => ({ response: "[0.1,0.2]" })),
      chat: vi.fn(),
      generate: vi.fn(),
      listModels: vi.fn()
    };

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Click the visual target and stop when activation is confirmed",
      reasoning: {} as any,
      vision: vision as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      2,
      "action-2",
      "Coordinate clicks require fresh visual grounding"
    );
    expect(sidecar.setTaskStrategy).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("has already executed successfully")
    );
  });
  it("stops when Rust rejects a hallucinated target before browser execution", async () => {
    const { sidecar, deps, execute } = setup([{ action: "invalid" }]);
    const res = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });
    expect(res.success).toBe(false);
    expect(execute).not.toHaveBeenCalled();
    expect(res.reply).toContain("Target absent");
  });
  it("discards an authorized action if the CDP adapter switched to another tab", async () => {
    const { sidecar, deps, execute, setAttachedTab } = setup([click]);
    (sidecar.nextTaskAction as any).mockImplementationOnce(async () => {
      setAttachedTab("tab-other");
      return {
        action: { actionId: "action-1", actionType: "click", targetId: 10 },
        profileId: "profile-test",
        tabId: "tab-test",
        pageOrigin: "https://example.com",
        observedAtMs: Date.now(),
        observationFingerprint: "a".repeat(64),
        generation: 1,
        latencyMs: 1,
        risk: "reversible",
        permission: "allow"
      };
    });

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(false);
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "Browser tab changed before action execution"
    );
    expect(execute).not.toHaveBeenCalled();
  });
  it("discards an action whose provenance points at a different page origin", async () => {
    const { sidecar, deps, execute } = setup([click]);
    (sidecar.nextTaskAction as any).mockImplementationOnce(async () => ({
      action: { actionId: "action-1", actionType: "click", targetId: 10 },
      profileId: "profile-test",
      tabId: "tab-test",
      pageOrigin: "https://attacker.example",
      observedAtMs: Date.now(),
      observationFingerprint: "b".repeat(64),
      generation: 1,
      latencyMs: 1,
      risk: "reversible",
      permission: "allow"
    }));

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(false);
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "Action provenance did not match the current page observation"
    );
    expect(execute).not.toHaveBeenCalled();
  });
  it("uses the local action loop when optional cloud macro planning fails", async () => {
    const { sidecar, deps } = setup([click, finish]);
    (sidecar.planWithProvider as any).mockRejectedValueOnce(new Error("offline"));
    const res = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "pesquise e encontre voos",
      reasoning: {} as any,
      planner: { provider: "ollama", endpoint: "http://localhost:11434" },
      deps,
      sidecar
    });
    expect(res.success).toBe(true);
    expect(sidecar.planWithProvider).toHaveBeenCalledTimes(1);
  });
  it("uses the configured action model for each decision and the controller model for macro planning", async () => {
    const { sidecar, deps } = setup([click, finish]);
    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "pesquise passagens",
      reasoning: {} as any,
      planner: { provider: "ollama", endpoint: "https://ollama.example" },
      plannerModel: "gemma4:31b-cloud",
      actionPlannerModel: "gemma4:12b",
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect(sidecar.planWithProvider).toHaveBeenCalledWith(
      "ollama",
      "gemma4:31b-cloud",
      expect.any(Array),
      expect.objectContaining({ endpoint: "https://ollama.example" })
    );
    expect(sidecar.nextTaskAction).toHaveBeenCalledTimes(2);
    expect((sidecar.nextTaskAction as any).mock.calls.map((call: unknown[]) => call[2])).toEqual([
      {
        provider: "ollama",
        endpoint: "https://ollama.example",
        model: "gemma4:12b"
      },
      {
        provider: "ollama",
        endpoint: "https://ollama.example",
        model: "gemma4:12b"
      }
    ]);
  });
  it("uses the pre-execution Laya gate to defer an unready target without executing it", async () => {
    const { sidecar, deps, execute } = setup([
      click,
      { ...finish, value: "Hospedagens Passagens" }
    ]);
    const evaluate = vi.fn(async ({ gate }: any) => ({
      effectiveBranch:
        gate === "intent-route"
          ? "DirectLocalAction"
          : gate === "pre-execution"
            ? "blocked"
            : "continue"
    }));
    deps.decisionGate = { evaluate } as any;

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect(evaluate.mock.calls.map(([request]) => request.gate)).toContain("pre-execution");
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "Laya deferred execution until the next page observation"
    );
    expect(execute).not.toHaveBeenCalled();
  });
  it("waits on a post-observation defer and avoids repeating the gate for the same page signature", async () => {
    const { sidecar, deps } = setup([click, finish]);
    let observations = 0;
    const evaluate = vi.fn(async ({ gate }: any) => {
      if (gate === "intent-route") return { effectiveBranch: "DirectLocalAction" };
      if (gate === "post-observation" && observations++ === 0) return { effectiveBranch: "defer" };
      return { effectiveBranch: "continue" };
    });
    deps.decisionGate = { evaluate } as any;

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect(sidecar.observeTask).toHaveBeenCalledTimes(3);
    expect(
      evaluate.mock.calls.filter(([request]) => request.gate === "post-observation")
    ).toHaveLength(2);
  });
  it("uses Laya loop recovery to stop safely when the page changes during planning", async () => {
    const { sidecar, deps, execute, navigate } = setup([click]);
    const nextAction = sidecar.nextTaskAction as any;
    nextAction.mockImplementationOnce(async () => {
      navigate("https://example.com/changed");
      return {
        action: { actionId: "action-1", actionType: "click", targetId: 10 },
        profileId: "profile-test",
        tabId: "tab-test",
        pageOrigin: "https://example.com",
        observedAtMs: Date.now(),
        observationFingerprint: "a".repeat(64),
        generation: 1,
        latencyMs: 1,
        risk: "reversible",
        permission: "allow"
      };
    });
    const evaluate = vi.fn(async ({ gate }: any) => ({
      effectiveBranch: gate === "intent-route" ? "DirectLocalAction" : "abort"
    }));
    deps.decisionGate = { evaluate } as any;

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(false);
    expect(evaluate.mock.calls.map(([request]) => request.gate)).toContain("loop-recovery");
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "Page changed during model inference"
    );
    expect(execute).not.toHaveBeenCalled();
  });
  it("rejects ungrounded coordinate clicks from reasoning", async () => {
    const { sidecar, deps, execute } = setup([
      { action: "click", thought: "Click guessed point", x: 40, y: 40 },
      { ...finish, value: "Passagens" }
    ]);

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect(execute).not.toHaveBeenCalled();
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "Coordinate clicks require fresh visual grounding"
    );
  });
  it("discards visual coordinates when the page changes during grounding", async () => {
    const { sidecar, deps, execute, setPage } = setup([
      { action: "visual_ground", thought: "Find button", value: "Continue" },
      { ...finish, value: "Updated page content" }
    ]);
    const vision = {
      analyzeImage: vi.fn(async () => {
        setPage("Updated page content");
        return { response: "[0.1,0.2]" };
      }),
      chat: vi.fn(),
      generate: vi.fn(),
      listModels: vi.fn()
    };
    (deps.browserManager as any).captureScreenshot = vi.fn(async () => "fresh-frame");

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      vision: vision as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect(execute).not.toHaveBeenCalled();
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "Page or tab changed during visual grounding"
    );
  });
  it("marks a command outcome uncertain and never replays it if the sidecar crashes after dispatch", async () => {
    const { sidecar, deps, execute } = setup([click, click]);
    (sidecar.recordTaskActionResult as any).mockImplementationOnce(async () => {
      (sidecar as any).status = { state: "error", capabilities: [], error: "process exited" };
      throw new Error("sidecar exited (code=1, signal=none)");
    });

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success).toBe(false);
    expect(result.reply).toContain("resultado da ação click é incerto");
    expect(result.reply).toContain("não será repetida automaticamente");
    expect(execute).toHaveBeenCalledTimes(1);
    expect(sidecar.nextTaskAction).toHaveBeenCalledTimes(1);
    expect(
      (deps.log as any).mock.calls.some(
        ([entry]: any[]) => entry.event === "rust-action-outcome-uncertain"
      )
    ).toBe(true);
  });
  it("confirms each autocomplete option before allowing the next form field to receive focus", async () => {
    const { sidecar, deps, execute, setPage, setMarks } = setup([
      { action: "type", thought: "Enter origin", target_id: 10, value: "Rio de Janeiro" },
      { action: "type", thought: "Move to destination", target_id: 20, value: "São Paulo" },
      { action: "click", thought: "Confirm origin suggestion", target_id: 11 },
      { action: "type", thought: "Enter destination", target_id: 20, value: "São Paulo" },
      { action: "click", thought: "Confirm destination suggestion", target_id: 21 },
      {
        action: "finish",
        thought: "Route prepared",
        target_id: null,
        value: "Resultados encontrados"
      }
    ]);
    const geometry = { rect: { x: 0, y: 0, width: 100, height: 30 }, center: { x: 50, y: 15 } };
    const origin = {
      ...geometry,
      id: 10,
      tagName: "input",
      inputType: "text",
      role: "combobox",
      ariaAutoComplete: "list",
      name: "origin",
      placeholder: "Origem",
      text: "Origem",
      xpath: '//*[@id="origin"]',
      value: ""
    };
    const destination = {
      ...geometry,
      id: 20,
      tagName: "input",
      inputType: "text",
      role: "combobox",
      ariaAutoComplete: "list",
      name: "destination",
      placeholder: "Destino",
      text: "Destino",
      xpath: '//*[@id="destination"]',
      value: ""
    };
    const originOption = {
      ...geometry,
      id: 11,
      tagName: "li",
      role: "option",
      text: "Rio de Janeiro, RJ",
      xpath: '//*[@id="origin-option"]'
    };
    const destinationOption = {
      ...geometry,
      id: 21,
      tagName: "li",
      role: "option",
      text: "São Paulo, SP",
      xpath: '//*[@id="destination-option"]'
    };
    const formFields = [
      {
        id: "origin",
        name: "Origem",
        placeholder: "Origem",
        type: "text",
        role: "combobox",
        autocomplete: "",
        ariaAutocomplete: "list",
        ariaExpanded: "true",
        value: "Rio de Janeiro"
      },
      {
        id: "destination",
        name: "Destino",
        placeholder: "Destino",
        type: "text",
        role: "combobox",
        autocomplete: "",
        ariaAutocomplete: "list",
        ariaExpanded: "true",
        value: "São Paulo"
      }
    ];
    let activeValue = "";
    const originalEvaluate = deps.browserManager!.evaluate.bind(deps.browserManager);
    vi.spyOn(deps.browserManager!, "evaluate").mockImplementation(async (expression: any) => {
      if (String(expression).includes("activeValue"))
        return {
          activeValue,
          activeText: null,
          editorText: null,
          bodyText: "Formulário de voos",
          bodyTextLength: 20
        } as any;
      return originalEvaluate(expression);
    });
    const emptyFields = formFields.map((field) => ({ ...field, value: "" }));
    setPage("Formulário de voos", emptyFields);
    setMarks([origin, destination]);
    (execute as any).mockImplementation(async (command: any) => {
      if (command.type === "replaceText" && command.data.id === 10) {
        activeValue = "Rio de Janeiro";
        setPage("Formulário de voos", formFields);
        setMarks([origin, destination, originOption]);
      } else if (command.type === "clickId" && command.data.id === 11) {
        activeValue = "Rio de Janeiro, RJ";
        setPage("Formulário de voos", [
          { ...formFields[0], value: "Rio de Janeiro, RJ", ariaExpanded: "false" },
          emptyFields[1]
        ]);
        setMarks([{ ...origin, value: "Rio de Janeiro, RJ", ariaExpanded: false }, destination]);
      } else if (command.type === "replaceText" && command.data.id === 20) {
        activeValue = "São Paulo";
        setPage("Formulário de voos", [
          { ...formFields[0], value: "Rio de Janeiro, RJ" },
          formFields[1]
        ]);
        setMarks([
          { ...origin, value: "Rio de Janeiro, RJ", ariaExpanded: false },
          destination,
          destinationOption
        ]);
      } else if (command.type === "clickId" && command.data.id === 21) {
        activeValue = "São Paulo, SP";
        setPage("Resultados encontrados: Rio de Janeiro, RJ → São Paulo, SP", [
          { ...formFields[0], value: "Rio de Janeiro, RJ", ariaExpanded: "false" },
          { ...formFields[1], value: "São Paulo, SP", ariaExpanded: "false" }
        ]);
        setMarks([
          { ...origin, value: "Rio de Janeiro, RJ", ariaExpanded: false },
          { ...destination, value: "São Paulo, SP", ariaExpanded: false }
        ]);
      }
    });

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Preencha origem Rio de Janeiro e destino São Paulo confirmando as sugestões.",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    const commands = (execute as any).mock.calls.map(([command]: any) => command);
    expect(
      commands.map((command: any) =>
        command.type === "replaceText" ? `type:${command.data.id}` : `click:${command.data.id}`
      )
    ).toEqual(["type:10", "click:11", "type:20", "click:21"]);
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      2,
      "action-2",
      expect.stringContaining("Autocomplete is pending")
    );
    expect(sidecar.setTaskStrategy).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("STRICT CURRENT FORM CONSTRAINT")
    );
    const finalFields = (sidecar.observeTask as any).mock.calls.at(-1)?.[1].fields as Array<{
      id: string;
      value: string;
    }>;
    expect(finalFields.find((field) => field.id === "origin")?.value).toBe("Rio de Janeiro, RJ");
    expect(finalFields.find((field) => field.id === "destination")?.value).toBe("São Paulo, SP");
  });

  it("rejects typing into a readonly date field and proceeds through a visible calendar control", async () => {
    const { sidecar, deps, execute, setPage, setMarks } = setup([
      { action: "type", thought: "Type a date", target_id: 30, value: "2026-10-14" },
      { action: "click", thought: "Choose calendar day", target_id: 31 },
      { action: "finish", thought: "Date selected", target_id: null, value: "2026-10-14" }
    ]);
    const dateField = {
      rect: { x: 0, y: 0, width: 100, height: 30 },
      center: { x: 50, y: 15 },
      id: 30,
      tagName: "input",
      inputType: "date",
      name: "departure",
      placeholder: "Departure",
      readOnly: true,
      editable: false,
      text: "Departure",
      xpath: '//*[@id="departure"]'
    };
    const day = {
      rect: { x: 0, y: 0, width: 100, height: 30 },
      center: { x: 50, y: 15 },
      id: 31,
      tagName: "button",
      role: "gridcell",
      text: "14 October 2026",
      xpath: '//*[@data-date="2026-10-14"]'
    };
    setPage("Departure date", [
      { id: "departure", name: "Departure", type: "date", readOnly: true, value: "" }
    ]);
    setMarks([dateField, day]);
    (execute as any).mockImplementation(async (command: any) => {
      if (command.type === "clickId" && command.data.id === 31) {
        setPage("Departure 2026-10-14", [
          { id: "departure", name: "Departure", type: "date", readOnly: true, value: "2026-10-14" }
        ]);
      }
    });

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Escolha 14 de outubro de 2026 no calendário.",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect((execute as any).mock.calls.map(([command]: any) => command)).toEqual([
      { type: "clickId", data: { id: 31 } }
    ]);
    expect(
      (
        (sidecar.observeTask as any).mock.calls.at(-1)?.[1].fields as Array<{
          id: string;
          value: string;
        }>
      ).find((field) => field.id === "departure")?.value
    ).toBe("2026-10-14");
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "Readonly field must be operated through its visible calendar UI"
    );
    expect(sidecar.setTaskStrategy).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("Open its visible calendar")
    );
  });
  it("refuses a completion quote not present in the current page", async () => {
    const { sidecar, deps, execute } = setup([
      { action: "finish", thought: "done", target_id: null, value: "fabricated" }
    ]);
    const res = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });
    expect(res.success).toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });
});

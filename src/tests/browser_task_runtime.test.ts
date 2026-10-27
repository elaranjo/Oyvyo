import { describe, it, expect, vi } from "vitest";
import { runBrowserTask as runBrowserTaskImpl, TASK_OBSERVATION } from "../core/browser_task_runtime";
import { RustSidecarClient } from "../core/rust_sidecar_client";
import { evaluatePermission, PermissionManager } from "../agents/agent_permissions";
import type { AssistantExecutionDeps } from "../ai/assistant_response";

function completionResponse(prompt: string, completed = true, explanation = "The requested delivery is present in the current page text.") {
  const quote = prompt.match(/Proposed exact page quote: (.*)/)?.[1] ?? "result";
  return {
    response: JSON.stringify({
      status: completed ? "complete" : "pending",
      completed,
      quote,
      confidence: 0.96,
      evidence: ["page_after"],
      explanation
    })
  };
}

const testReasoning = {
  chat: async ({ messages }: any) => {
    const prompt = String(messages?.[0]?.content ?? "");
    if (prompt.includes("TASK COMPLETION ASSESSMENT")) {
      return completionResponse(prompt);
    }
    const before = prompt.match(/BEFORE PAGE \(reference before_page\): (.*)/)?.[1];
    const after = prompt.match(/AFTER PAGE \(reference after_page\): (.*)/)?.[1];
    return {
      response: JSON.stringify({
        effect: before && after && before === after ? "not_confirmed" : "confirmed",
        impact: "nonblocking",
        evidence: ["before_page", "after_page"],
        uncertainty: null
      })
    };
  }
};

const runBrowserTask = (options: any) => runBrowserTaskImpl({
  ...options,
  reasoning: typeof options.reasoning?.chat === "function" ? options.reasoning : testReasoning
});

function setup(actions: Record<string, unknown>[]) {
  let text = "Hospedagens Passagens";
  let url = "https://example.com";
  let fields: Array<Record<string, any>> = [];
  let marks: Array<Record<string, any>> = [];
  let generation = 0;
  let attachedTabId = "tab-test";
  let attachedProfileId = "profile-test";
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
  const execute = vi.fn(async (command?: any) => {
    void command;
    text = "Busca de voos";
  });
  const reasoning = {
    chat: vi.fn(async ({ messages }: any) => {
      const prompt = String(messages?.[0]?.content ?? "");
      if (prompt.includes("TASK COMPLETION ASSESSMENT")) {
        const quote = prompt.match(/Proposed exact page quote: (.*)/)?.[1] ?? "result";
        return { response: JSON.stringify({ status: "complete", completed: true, quote, confidence: 0.96, evidence: ["page_after"], explanation: "The requested delivery is present in the current page text." }) };
      }
      const before = prompt.match(/BEFORE PAGE \(reference before_page\): (.*)/)?.[1];
      const after = prompt.match(/AFTER PAGE \(reference after_page\): (.*)/)?.[1];
      const effect = before && after && before === after ? "not_confirmed" : "confirmed";
      return {
        response: JSON.stringify({
          effect,
          impact: "nonblocking",
          evidence: ["before_page", "after_page"],
          uncertainty: null
        })
      };
    }),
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
      capabilities: ["agent.action-loop", "agent.effect-verification.v1", "agent.objective-revision.v1", "agent.completion-assessment.v1", "agent.completion-assessment.v2", "agent.task-suspension.v1", "providers.macro-planning", "providers.action-planning", "providers.vision-assessment", "providers.vision-assessment.v2"]
    },
    classifyInstruction: vi.fn(async (instruction: string) =>
      instruction.includes("pesquise") ? "complex_cloud_escalation" : "direct_local_action"
    ),
    startTask: vi.fn(async (_id: string, instruction: string) => ({
      route: instruction.includes("pesquise") ? "complex_cloud_escalation" : "direct_local_action",
      state: taskState
    })),
    resumeTask: vi.fn(async (taskId: string) => ({
      state: { ...taskState, task_id: taskId, status: "Planning", step_count: 7 },
      objectiveRevision: 3,
      observationGeneration: 11
    })),
    setTaskStrategy: vi.fn(async () => undefined),
    updateTaskObjective: vi.fn(async () => ({ objectiveRevision: 2, changed: true, state: taskState })),
    planWithProvider: vi.fn(async () => JSON.stringify({ steps: ["Open the flight page"] })),
    assessWithProviderVision: vi.fn(async (_provider: string, _model: string, _provenance: any, prompt: string) =>
      prompt.includes("TASK COMPLETION ASSESSMENT")
        ? JSON.stringify({ status: "complete", completed: true, quote: "Busca de voos", confidence: 0.96, evidence: ["page_after", "visual_after"], explanation: "The requested delivery is visible." })
        : JSON.stringify({ effect: "confirmed", impact: "nonblocking", evidence: ["before_page", "after_page", "visual_after"], uncertainty: null })
    ),
    observeTask: vi.fn(async (_taskId: string, observation: any) => {
      generation = observation.generation;
      return {
        generation,
        acceptedNodes: observation.nodes.length,
        observationFingerprint: generation.toString(16).padStart(64, "0"),
        observedAtMs: Date.now()
      };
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
        kind: "action",
        action: {
          actionId: `action-${generation}`,
          actionType: parsed.action,
          targetId: parsed.target_id ?? undefined,
          x: parsed.x ?? undefined,
          y: parsed.y ?? undefined,
          value: parsed.value ?? undefined,
          thought: parsed.thought,
          effectDependency: parsed.effect_dependency ?? "independent"
        },
        profileId: "profile-test",
        tabId: "tab-test",
        pageOrigin: "https://example.com",
        observedAtMs: Date.now(),
        observationFingerprint: generation.toString(16).padStart(64, "0"),
        expectedOutcome: parsed.expected_outcome ?? parsed.thought ?? `The ${parsed.action} action has its intended consequence`,
        objectiveRevision: parsed.objective_revision ?? 1,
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
    recordTaskActionResult: vi.fn(async () => {
        taskState.step_count++;
        // An action without page evidence is recoverable feedback, not a terminal task failure.
        taskState.status = "Planning";
        return taskState;
    }),
    pauseTask: vi.fn(async () => {
      taskState.status = "Paused";
      return taskState;
    }),
    assessTaskEffect: vi.fn(async () => {
      taskState.status = "Planning";
      return taskState;
    }),
    assessTaskCompletion: vi.fn(async (assessment: any) => {
      taskState.status = assessment.completed ? "Completed" : "Planning";
      return { completed: assessment.completed, status: assessment.status ?? (assessment.completed ? "complete" : "pending"), state: taskState };
    }),
    recordTaskIntervention: vi.fn(async () => taskState),
    requestTaskHelp: vi.fn(async (_taskId: string, message: string) => ({
      message,
      state: { ...taskState, status: "WaitingForHelp" }
    })),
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
    decisionGate: {
      evaluate: vi.fn(async ({ gate, fallback }: any) => ({
        applied: true,
        effectiveBranch: gate === "effect-triage" || gate === "completion-triage" ? "structured_sufficient" : fallback
      }))
    } as any,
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
      attachToTab: vi.fn(async (tabId: string) => {
        attachedTabId = tabId;
        attachedProfileId = "profile-test";
        return {};
      }),
      getCurrentTabId: () => attachedTabId,
      getCurrentProfileId: () => attachedProfileId,
      waitForStability: vi.fn(async () => true),
      captureScreenshot: vi.fn(async () => undefined),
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
    },
    setAttachedProfile: (profileId: string) => {
      attachedProfileId = profileId;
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
  it("gives action planning a bounded deadline independent from effect verification capture", async () => {
    const { sidecar, deps, setPage } = setup([{ ...finish, value: "Hospedagens" }]);
    setPage("Hospedagens");

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Hospedagens",
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect((sidecar.nextTaskAction as any).mock.calls[0][3]).toBe(210_000);
  });

  it("revises the objective only after reasoning classifies user guidance as a changed goal", async () => {
    const { sidecar, deps, execute } = setup([
      click,
      { ...finish, value: "Hospedagens", objective_revision: 2 }
    ]);
    const guidanceReasoning = {
      chat: vi.fn(async ({ messages }: any) => {
        const prompt = String(messages?.[0]?.content ?? "");
        if (prompt.includes("Classify whether the user's latest message")) {
          return { response: JSON.stringify({
            objective_changed: true,
            objective: "Abra a página de Hospedagens e leia o título",
            confidence: 0.94
          }) };
        }
        if (prompt.includes("TASK COMPLETION ASSESSMENT")) return completionResponse(prompt);
        return { response: JSON.stringify({
          effect: "confirmed",
          impact: "nonblocking",
          evidence: ["before_page", "after_page"],
          uncertainty: null
        }) };
      })
    };
    let guidanceReads = 0;

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: guidanceReasoning as any,
      takeUserGuidance: () => guidanceReads++ === 1 ? ["Mude o objetivo: abra Hospedagens e leia o título"] : [],
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String), 1, "action-1", "User guidance arrived while the action was being planned"
    );
    expect(sidecar.updateTaskObjective).toHaveBeenCalledWith(
      expect.any(String), "Abra a página de Hospedagens e leia o título"
    );
    expect(sidecar.setTaskStrategy).toHaveBeenLastCalledWith(
      expect.any(String), "Abra a página de Hospedagens e leia o título"
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it("keeps 'se vira' as guidance and does not revise the objective", async () => {
    const { sidecar, deps } = setup([click]);
    let guidanceReads = 0;
    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: { chat: vi.fn(async () => ({ response: JSON.stringify({ objective_changed: false, objective: null, confidence: 0.99 }) })) },
      takeUserGuidance: () => guidanceReads++ === 0 ? ["se vira"] : [],
      deps,
      sidecar
    });
    expect(result.success).toBe(false);
    expect(sidecar.updateTaskObjective).not.toHaveBeenCalled();
  });

  it("resumes from user guidance when goal classification fails without spending another external retry", async () => {
    const { sidecar, deps, setPage } = setup([{ ...finish, value: "Visible result" }]);
    setPage("Visible result");
    (sidecar.nextTaskAction as any).mockResolvedValueOnce({
      kind: "help",
      message: "A previous recovery round was exhausted."
    });
    let waitingForHelp = false;
    let guidanceSent = false;
    deps.progress = vi.fn((event: any) => {
      if (event.type === "waitingForHelp") waitingForHelp = true;
    });
    const reasoning = {
      chat: vi.fn(async ({ messages }: any) => {
        const prompt = String(messages?.[0]?.content ?? "");
        if (prompt.includes("Classify whether the user's latest message")) {
          throw new Error("local classifier unavailable");
        }
        if (prompt.includes("TASK COMPLETION ASSESSMENT")) return completionResponse(prompt);
        return {
          response: JSON.stringify({
            effect: "confirmed",
            impact: "nonblocking",
            evidence: ["before_page", "after_page"],
            uncertainty: null
          })
        };
      })
    };

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Mostre o resultado atual",
      reasoning,
      planner: { provider: "ollama", endpoint: "https://configured.example" },
      actionPlannerModel: "configured-reasoning-model",
      takeUserGuidance: () => {
        if (waitingForHelp && !guidanceSent) {
          guidanceSent = true;
          return ["se vira; continue a mesma tarefa"];
        }
        return [];
      },
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(sidecar.planWithProvider).not.toHaveBeenCalled();
    expect(sidecar.setTaskStrategy).toHaveBeenCalledTimes(1);
    expect(sidecar.updateTaskObjective).not.toHaveBeenCalled();
    expect((sidecar.nextTaskAction as any).mock.calls.at(-1)?.[3]).toBe(210_000);
  });

  it("discards a delayed action from the old objective revision and continues the same task", async () => {
    const { sidecar, deps, execute } = setup([
      click,
      { action: "click", thought: "Open the old destination", target_id: 10, objective_revision: 1 },
      { ...finish, value: "Hospedagens", objective_revision: 2 }
    ]);
    let guidanceReads = 0;
    const reasoning = {
      chat: vi.fn(async ({ messages }: any) => {
        const prompt = String(messages?.[0]?.content ?? "");
        if (prompt.includes("Classify whether the user's latest message")) {
          return { response: JSON.stringify({
            objective_changed: true,
            objective: "Abra Hospedagens e confirme o título",
            confidence: 0.96
          }) };
        }
        if (prompt.includes("TASK COMPLETION ASSESSMENT")) return completionResponse(prompt);
        return { response: JSON.stringify({
          effect: "confirmed", impact: "nonblocking", evidence: ["before_page", "after_page"], uncertainty: null
        }) };
      })
    };
    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: reasoning as any,
      takeUserGuidance: () => guidanceReads++ === 1 ? ["Mude o objetivo: confirme o título de Hospedagens"] : [],
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(sidecar.updateTaskObjective).toHaveBeenCalledWith(
      expect.any(String), "Abra Hospedagens e confirme o título"
    );
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String), 2, "action-2", "Action response was created for an obsolete page or objective revision"
    );
    expect(execute).not.toHaveBeenCalled();
    expect(new Set((sidecar.observeTask as any).mock.calls.map((call: any[]) => call[0])).size).toBe(1);
  });

  it("discards a visual assessment invalidated by navigation in flight and reevaluates fresh evidence", async () => {
    const { sidecar, deps, execute, setPage } = setup([
      click,
      { ...finish, value: "resultado de voos ainda está visível" }
    ]);
    (deps.browserManager as any).captureScreenshot = vi.fn(async () => "actual-frame");
    (deps.decisionGate!.evaluate as any).mockImplementation(async ({ gate, fallback }: any) => ({
      applied: true,
      effectiveBranch: gate === "effect-triage" ? "visual_needed" : fallback
    }));
    (sidecar.assessWithProviderVision as any)
      .mockImplementationOnce(async () => {
        setPage("Navegação inesperada; resultado de voos ainda está visível");
        return JSON.stringify({ effect: "confirmed", impact: "nonblocking", evidence: ["before_page", "after_page", "visual_after"], uncertainty: null });
      })
      .mockResolvedValueOnce(JSON.stringify({ effect: "not_confirmed", impact: "requires_adaptation", evidence: ["before_page", "after_page", "visual_after"], uncertainty: null }));

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Reach the requested result",
      reasoning: {} as any,
      planner: { provider: "anthropic" },
      actionPlannerModel: "claude-sonnet",
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    const triageCall = (deps.decisionGate!.evaluate as any).mock.calls.find(([request]: any[]) => request.gate === "effect-triage");
    expect(triageCall?.[0].state).toMatchObject({
      objective: "Reach the requested result",
      expectedEffect: "Abrir Passagens",
      actionType: "click",
      recentActionTypes: [{ action: "clickId", status: "in_progress" }],
      evidenceLimitations: {
        stabilizationTimedOut: false,
        preActionFrameAvailable: true,
        beforeTextTruncated: false,
        afterTextTruncated: false,
        beforeFieldsTruncated: false,
        afterFieldsTruncated: false,
        visualViewportWithinConfiguredBounds: true
      }
    });
    expect(sidecar.assessTaskEffect).toHaveBeenCalledTimes(1);
    expect(sidecar.assessWithProviderVision).toHaveBeenCalledTimes(2);
    expect(sidecar.assessTaskEffect).toHaveBeenCalledWith(expect.objectContaining({
      afterGeneration: 3,
      effect: "not_confirmed",
      impact: "requires_adaptation"
    }));
    expect(execute).toHaveBeenCalledTimes(1);
    expect((sidecar.observeTask as any).mock.calls.map((call: any[]) => call[1].generation)).toEqual([1, 2, 3]);
    const trace = (deps.log as any).mock.calls
      .map(([entry]: any[]) => entry)
      .filter((entry: any) => Number.isSafeInteger(entry.eventSequence));
    expect(trace.length).toBeGreaterThan(0);
    expect(trace.map((entry: any) => entry.eventSequence)).toEqual(
      trace.map((_: any, index: number) => index + 1)
    );
    expect(new Set(trace.map((entry: any) => entry.taskId)).size).toBe(1);
    expect(trace.every((entry: any) =>
      entry.profileId === "profile-test" &&
      entry.tabId === "tab-test" &&
      entry.objectiveRevision === 1 &&
      Number.isFinite(entry.timestamp)
    )).toBe(true);
    expect(trace.some((entry: any) =>
      entry.event === "rust-action-selected" && entry.actionType === "click"
    )).toBe(true);
    expect(JSON.stringify(trace)).not.toContain("query");
    expect(JSON.stringify(trace)).not.toContain("Rio de Janeiro");
  });

  it("treats repeated malformed multimodal responses as inconclusive and continues without asking for help", async () => {
    const { sidecar, deps } = setup([click, finish]);
    (deps.browserManager as any).captureScreenshot = vi.fn(async () => "synthetic-original-frame");
    (deps.decisionGate!.evaluate as any).mockImplementation(async ({ gate, fallback }: any) => ({
      applied: true,
      effectiveBranch: gate === "effect-triage" ? "visual_needed" : fallback
    }));
    (sidecar.assessWithProviderVision as any).mockResolvedValue(
      JSON.stringify({ visual_after: "confirmed" })
    );

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Open the requested flight results",
      reasoning: {} as any,
      planner: { provider: "ollama", endpoint: "http://127.0.0.1:11434" },
      actionPlannerModel: "vision-reasoning-fixture",
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(sidecar.assessWithProviderVision).toHaveBeenCalledTimes(2);
    expect((sidecar.assessWithProviderVision as any).mock.calls[1][3]).toContain("OUTPUT REPAIR");
    expect(sidecar.assessTaskEffect).toHaveBeenCalledWith(expect.objectContaining({
      effect: "uncertain",
      assessor: "local_reasoning",
      evidence: expect.arrayContaining([
        expect.objectContaining({ source: "page_observation" })
      ])
    }));
    expect((sidecar.assessTaskEffect as any).mock.calls[0][0].evidence)
      .not.toEqual(expect.arrayContaining([expect.objectContaining({ source: "visual_reasoning_model" })]));
    expect(sidecar.nextTaskAction).toHaveBeenCalledTimes(2);
    expect(sidecar.requestTaskHelp).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith(expect.objectContaining({ event: "visual-effect-provider-failed" }));
    expect(deps.log).toHaveBeenCalledWith(expect.objectContaining({ event: "visual-effect-output-repair" }));
  });

  it("repairs one malformed visual assessment within the same inference budget and reuses the original frame", async () => {
    const { sidecar, deps } = setup([click, finish]);
    (deps.browserManager as any).captureScreenshot = vi.fn(async () => "synthetic-original-frame");
    (deps.decisionGate!.evaluate as any).mockImplementation(async ({ gate, fallback }: any) => ({
      applied: true,
      effectiveBranch: gate === "effect-triage" ? "visual_needed" : fallback
    }));
    (sidecar.assessWithProviderVision as any)
      .mockResolvedValueOnce(JSON.stringify({
        effect: "confirmed", impact: "nonblocking", evidence: ["after_page", "visual_after"], uncertainty: null
      }))
      .mockResolvedValueOnce(JSON.stringify({
        effect: "confirmed", impact: "nonblocking", evidence: ["before_page", "after_page", "visual_after"], uncertainty: null
      }));

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Open the requested flight results",
      reasoning: {} as any,
      planner: { provider: "ollama", endpoint: "http://127.0.0.1:11434" },
      actionPlannerModel: "vision-reasoning-fixture",
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(sidecar.assessWithProviderVision).toHaveBeenCalledTimes(2);
    expect((sidecar.assessWithProviderVision as any).mock.calls[1][3]).toContain("OUTPUT REPAIR");
    expect((sidecar.assessWithProviderVision as any).mock.calls[1][4]).toBe("synthetic-original-frame");
    expect(sidecar.assessTaskEffect).toHaveBeenCalledWith(expect.objectContaining({
      effect: "confirmed",
      assessor: "external_reasoning",
      evidence: expect.arrayContaining([
        expect.objectContaining({ source: "visual_reasoning_model" })
      ])
    }));
    expect(sidecar.requestTaskHelp).not.toHaveBeenCalled();
  });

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
      1000,
      permissionRules,
      expect.objectContaining({
        maxCaptureBytes: 3 * 1024 * 1024,
        maxPayloadBytes: 5 * 1024 * 1024,
        inferenceTimeoutMs: 30_000,
        stabilizationWindowMs: 800,
      })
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
      expect.stringContaining("continue the current user objective: Pesquise por passagens")
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("rejects text input on a non-editable target and replans with the reason", async () => {
    const { sidecar, deps, execute, setMarks } = setup([
      {
        action: "type",
        thought: "Enter the query in the search field",
        target_id: 3,
        value: "coalas"
      },
      { action: "finish", thought: "The current page contains Passagens", target_id: null, value: "Passagens" }
    ]);
    setMarks([
      {
        id: 3,
        tagName: "BUTTON",
        role: "button",
        editable: false,
        text: "Pesquisar",
        rect: { x: 0, y: 0, width: 40, height: 20 },
        center: { x: 20, y: 10 }
      },
      {
        id: 4,
        tagName: "INPUT",
        role: "textbox",
        editable: true,
        text: "Pesquisar",
        rect: { x: 50, y: 0, width: 100, height: 20 },
        center: { x: 100, y: 10 }
      }
    ]);

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Pesquise por coalas",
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
      "Text action target is not an editable control in the current observation"
    );
    expect(sidecar.setTaskStrategy).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("Target 3 is not editable")
    );
    expect((sidecar.observeTask as any).mock.calls[0][1].nodes[0].description).toContain("editable=false");
  });

  it("passes a sanitized executor failure into the next planning decision", async () => {
    const privateQuery = "private-search-term";
    const { sidecar, deps, execute, setMarks } = setup([
      { action: "type", thought: "Enter the search query", target_id: 10, value: privateQuery },
      { action: "finish", thought: "The current page is still available", target_id: null, value: "Hospedagens" }
    ]);
    setMarks([
      {
        id: 10,
        tagName: "INPUT",
        role: "textbox",
        editable: true,
        text: "Search",
        rect: { x: 0, y: 0, width: 100, height: 20 },
        center: { x: 50, y: 10 }
      }
    ]);
    execute.mockRejectedValueOnce(
      new Error("Visual element ID 10 is not editable (INPUT role=button)")
    );

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Pesquise por um item",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(sidecar.setTaskStrategy).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("failed because the target is not editable")
    );
    const strategies = (sidecar.setTaskStrategy as any).mock.calls.map((call: any[]) => call[1]).join("\n");
    expect(strategies).not.toContain(privateQuery);
  });

  it("keeps command success separate from an unconfirmed page effect", async () => {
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
      expect.stringContaining('"executionStatus":"succeeded"'),
      "https://example.com",
      true,
      "succeeded"
    );
    expect(sidecar.assessTaskEffect).toHaveBeenCalledWith(expect.objectContaining({ effect: "not_confirmed" }));
  });

  it("continues when a filled search field is not yet the requested delivery", async () => {
    const { sidecar, deps, execute, setPage, setMarks } = setup([
      { action: "type", thought: "Enter the query", target_id: 10, value: "blue widgets" },
      { action: "finish", thought: "The task is complete", value: "Search form" },
      { action: "key", thought: "Submit the search", value: "Enter" },
      { action: "finish", thought: "The requested results are visible", value: "Results: 42 flights" }
    ]);
    setMarks([{
      id: 10,
      text: "Search",
      tagName: "INPUT",
      role: "textbox",
      editable: true,
      rect: { x: 1, y: 1, width: 180, height: 24 },
      center: { x: 91, y: 13 }
    }]);
    execute.mockImplementation(async (command: any) => {
      if (command.type === "replaceText") {
        setPage("Search form", [{ name: "q", type: "text", value: "blue widgets" }]);
      } else if (command.type === "keyPress") {
        setPage("Results: 42 flights", []);
      }
    });
    const reasoning = {
      chat: vi.fn(async ({ messages }: any) => {
        const prompt = String(messages?.[0]?.content ?? "");
        if (prompt.includes("TASK COMPLETION ASSESSMENT")) {
          const delivered = prompt.includes("Results: 42 flights");
          return completionResponse(
            prompt,
            delivered,
            delivered
              ? "The requested search results are visible."
              : "The query is only present in an editable field; it has not been submitted and no results are visible."
          );
        }
        return { response: JSON.stringify({
          effect: "confirmed",
          impact: "nonblocking",
          evidence: ["before_page", "after_page"],
          uncertainty: null
        }) };
      })
    };

    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    let result;
    try {
      result = await runBrowserTask({
        browserScope: { profileId: "profile-test", tabId: "tab-test" },
        instruction: "Search for blue widgets and show the resulting information.",
        reasoning: reasoning as any,
        deps,
        sidecar
      });
    } finally {
      consoleLog.mockRestore();
    }

    expect(result.success, result.reply).toBe(true);
    expect(execute.mock.calls.map(([command]: any[]) => command.type)).toEqual(["replaceText", "keyPress"]);
    expect((sidecar.assessTaskCompletion as any).mock.calls.map(([assessment]: any[]) => assessment.completed)).toEqual([false, false, true]);
    expect(result.reply).toContain("Results: 42 flights");
    const telemetry = JSON.stringify((deps.log as any).mock.calls);
    expect(telemetry).not.toContain("blue widgets");
    expect(JSON.stringify(consoleLog.mock.calls)).not.toContain("blue widgets");
    expect(telemetry).toContain("rust-effect-assessed");
    expect(telemetry).toContain("rust-task-completion-assessed");
  });

  it("reconciles the original goal after a verified action and stops before repeating a successful search", async () => {
    const { sidecar, deps, execute, setMarks, setPage } = setup([
      { action: "click", thought: "Submit the search", target_id: 10 },
      { action: "click", thought: "Repeat the search", target_id: 10 }
    ]);
    setMarks([{
      id: 10,
      text: "Search",
      tagName: "BUTTON",
      role: "button",
      rect: { x: 1, y: 1, width: 80, height: 24 },
      center: { x: 41, y: 13 }
    }]);
    execute.mockImplementation(async () => {
      setPage("Results: Blue widgets", []);
      (deps.browserManager!.evaluate as any).mockImplementation(async (expression: string) => {
        if (expression === TASK_OBSERVATION) return {
          url: "https://example.com/results", title: "Results", text: "Results: Blue widgets", fields: [],
          width: 1000, height: 800, scrollY: 0, scrollHeight: 800
        };
        if (expression === "window.location.href") return "https://example.com/results";
        if (expression === "document.readyState") return "complete";
        return { nodeCount: 20, bodyText: "Results: Blue widgets", bodyTextLength: 20 };
      });
    });
    const reasoning = {
      chat: vi.fn(async ({ messages }: any) => {
        const prompt = String(messages?.[0]?.content ?? "");
        if (prompt.includes("TASK COMPLETION ASSESSMENT")) {
          const completed = prompt.includes("Results: Blue widgets");
          return { response: JSON.stringify({
            status: completed ? "complete" : "pending",
            completed,
            quote: completed ? "Results: Blue widgets" : null,
            confidence: 0.97,
            evidence: ["page_after"],
            explanation: completed ? "The requested search results are visible." : "The search has not produced results yet."
          }) };
        }
        return { response: JSON.stringify({
          effect: "confirmed",
          impact: "nonblocking",
          evidence: ["before_page", "after_page"],
          uncertainty: null
        }) };
      })
    };

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Search for blue widgets and show the results.",
      reasoning: reasoning as any,
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(sidecar.nextTaskAction).toHaveBeenCalledTimes(1);
    expect(sidecar.assessTaskCompletion).toHaveBeenCalledWith(expect.objectContaining({
      actionId: undefined,
      status: "complete",
      completed: true,
      quote: "Results: Blue widgets"
    }));
    expect(result.reply).toContain("Results: Blue widgets");
    expect(JSON.stringify((deps.log as any).mock.calls)).toContain("proactive_goal_reconciliation");
  });

  it("bounds the verification wait and declines oversized screenshots", async () => {
    const { sidecar, deps, reasoning } = setup([click, finish]);
    const captureScreenshot = (deps.browserManager as any).captureScreenshot as ReturnType<typeof vi.fn>;
    const waitForStability = (deps.browserManager as any).waitForStability as ReturnType<typeof vi.fn>;
    (deps.decisionGate!.evaluate as any).mockImplementation(async ({ gate, fallback }: any) => ({
      applied: true,
      effectiveBranch: gate === "effect-triage" ? "visual_needed" : fallback
    }));
    captureScreenshot.mockResolvedValue("A".repeat(100_000));
    waitForStability.mockResolvedValue(false);
    const analyzeImage = vi.fn(async () => ({ response: "visual evidence" }));
    const limits = {
      maxCaptureBytes: 64 * 1024,
      maxPayloadBytes: 128 * 1024,
      maxCaptureWidth: 1920,
      maxCaptureHeight: 1200,
      inferenceTimeoutMs: 5_000,
      stabilizationWindowMs: 300,
    };

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Open the visible results",
      reasoning,
      vision: { analyzeImage, chat: vi.fn(), generate: vi.fn(), listModels: vi.fn() },
      effectVerificationLimits: limits,
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect(waitForStability).toHaveBeenCalledWith({ timeoutMs: 300 });
    expect(analyzeImage).not.toHaveBeenCalled();
    expect(reasoning.chat).toHaveBeenCalledWith(expect.objectContaining({
      messages: [expect.objectContaining({ content: expect.stringContaining("did not stabilize within the configured bounded window") })]
    }));
  });

  it("declares an unavailable pre-action frame and never invents a visual comparison", async () => {
    const { sidecar, deps } = setup([click, finish]);
    const capture = (deps.browserManager as any).captureScreenshot as ReturnType<typeof vi.fn>;
    capture.mockResolvedValueOnce(undefined).mockResolvedValueOnce("after-frame-only");
    (deps.decisionGate!.evaluate as any).mockImplementation(async ({ gate, fallback }: any) => ({
      applied: true,
      effectiveBranch: gate === "effect-triage" ? "visual_needed" : fallback
    }));
    (sidecar.assessWithProviderVision as any).mockResolvedValue(
      JSON.stringify({ effect: "confirmed", impact: "nonblocking", evidence: ["before_page", "after_page", "visual_after"], uncertainty: null })
    );

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Open the visible results",
      reasoning: {} as any,
      planner: { provider: "anthropic" },
      actionPlannerModel: "claude-sonnet",
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(sidecar.assessWithProviderVision).toHaveBeenCalledWith(
      "anthropic",
      "claude-sonnet",
      expect.any(Object),
      expect.stringContaining("No consistent pre-action frame is available"),
      "after-frame-only",
      expect.objectContaining({ beforeImageBase64: undefined })
    );
    const assessment = (sidecar.assessTaskEffect as any).mock.calls[0][0];
    const visualEvidence = assessment.evidence.filter((entry: any) => entry.source === "visual_reasoning_model");
    expect(visualEvidence).toHaveLength(1);
    expect(visualEvidence[0].generation).toBe(2);
  });

  it("drops a captured pre-action frame when cancellation arrives before dispatch", async () => {
    const { sidecar, deps, execute } = setup([click, finish]);
    let captureCompleted = false;
    (deps.browserManager as any).captureScreenshot = vi.fn(async () => {
      captureCompleted = true;
      return "transient-private-frame";
    });
    deps.isCancelled = () => captureCompleted;

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Open the visible results",
      reasoning: {} as any,
      planner: { provider: "anthropic" },
      actionPlannerModel: "claude-sonnet",
      deps,
      sidecar
    });

    expect(result.success).toBe(false);
    expect(execute).not.toHaveBeenCalled();
    const trace = JSON.stringify((deps.log as any).mock.calls);
    expect(trace).not.toContain("transient-private-frame");
  });

  it("does not count a wait command as progress without a verified effect", async () => {
    const { sidecar, deps } = setup([
      { action: "wait", thought: "The requested result becomes visible after the page settles" },
      { ...finish, value: "Passagens" }
    ]);
    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Reach the result visible on the page.",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(result.parsed?.plan?.[0].status).toBe("failed");
    expect(sidecar.recordTaskActionResult).toHaveBeenCalledWith(
      expect.any(String),
      1,
      expect.objectContaining({ actionType: "wait" }),
      expect.any(String),
      "https://example.com",
      true,
      "succeeded"
    );
    expect(sidecar.assessTaskEffect).toHaveBeenCalledWith(
      expect.objectContaining({ effect: "not_confirmed", impact: "nonblocking" })
    );
  });

  it.each([
    {
      name: "an unchanged page",
      page: "Hospedagens Passagens",
      executionStatus: "succeeded",
      effect: "not_confirmed",
      impact: "nonblocking",
      throws: false
    },
    {
      name: "an unrelated page change",
      page: "An unrelated banner appeared. Passagens",
      executionStatus: "succeeded",
      effect: "not_confirmed",
      impact: "requires_adaptation",
      throws: false
    },
    {
      name: "a visible error after successful dispatch",
      page: "A temporary error occurred. Passagens",
      executionStatus: "succeeded",
      effect: "not_confirmed",
      impact: "error_or_blocked",
      throws: false
    },
    {
      name: "a confirmed effect with a separate task impact",
      page: "The requested result is visible, but an unrelated warning remains. Passagens",
      executionStatus: "succeeded",
      effect: "confirmed",
      impact: "requires_adaptation",
      throws: false
    },
    {
      name: "partial page progress after an executor error",
      page: "Part of the requested update is visible. Passagens",
      executionStatus: "failed",
      effect: "not_confirmed",
      impact: "requires_adaptation",
      throws: true
    }
  ])("assesses effect and task impact independently for $name", async ({ page, executionStatus, effect, impact, throws }) => {
    const { sidecar, deps, execute, setPage } = setup([click, { ...finish, value: "Passagens" }]);
    execute.mockImplementationOnce(async () => {
      setPage(page);
      if (throws) throw new Error("executor reported a transient failure");
    });
    const reasoning = {
      chat: vi.fn(async ({ messages }: any) => {
        const prompt = String(messages?.[0]?.content ?? "");
        if (prompt.includes("TASK COMPLETION ASSESSMENT")) return completionResponse(prompt);
        return { response: JSON.stringify({ effect, impact, evidence: ["before_page", "after_page"], uncertainty: null }) };
      })
    };

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Reach the requested result on the current page.",
      reasoning: reasoning as any,
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(JSON.parse((sidecar.recordTaskActionResult as any).mock.calls[0][3])).toMatchObject({
      executionStatus,
      pageChanged: page !== "Hospedagens Passagens"
    });
    expect(sidecar.assessTaskEffect).toHaveBeenCalledWith(expect.objectContaining({ effect, impact }));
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
    expect(serializedLogs).toContain("actionType");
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
        new Promise<{ approved: boolean; reason?: string }>((resolve) => {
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
      return new Promise<{ approved: boolean; reason?: string }>((resolve) =>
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
    const frames = [
      "frame-ground-1", "frame-before-1", "frame-verify-1",
      "frame-ground-2", "frame-before-2", "frame-verify-2"
    ];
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
        .mockResolvedValueOnce({ response: "[0.8,0.9]" })
        .mockResolvedValueOnce({ response: "The second button interaction is visible." }),
      chat: vi.fn(),
      generate: vi.fn(),
      listModels: vi.fn()
    };
    (deps.decisionGate!.evaluate as any).mockImplementation(async ({ gate, fallback }: any) => ({
      applied: true,
      effectiveBranch: gate === "effect-triage" ? "visual_needed" : fallback
    }));

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      vision: vision as any,
      planner: { provider: "anthropic" },
      actionPlannerModel: "claude-sonnet",
      deps,
      sidecar
    });

    expect(result.success).toBe(true);
    expect((deps.browserManager as any).captureScreenshot).toHaveBeenCalledTimes(6);
    expect((deps.browserManager as any).captureScreenshot.mock.calls.every(([tabId]: any[]) => tabId === "tab-test")).toBe(true);
    expect(vision.analyzeImage).toHaveBeenNthCalledWith(
      1,
      "frame-ground-1",
      expect.stringContaining("First button"),
      "showui-2b:grounding"
    );
    expect(vision.analyzeImage).toHaveBeenNthCalledWith(
      2,
      "frame-ground-2",
      expect.stringContaining("Second button"),
      "showui-2b:grounding"
    );
    expect(vision.analyzeImage).toHaveBeenCalledTimes(2);
    expect(sidecar.assessWithProviderVision).toHaveBeenNthCalledWith(
      1,
      "anthropic",
      "claude-sonnet",
      expect.objectContaining({ taskId: expect.any(String), objectiveRevision: 1, actionId: expect.any(String), generation: 2 }),
      expect.stringContaining("Original after screenshot attached to this request: true"),
      "frame-verify-1",
      expect.objectContaining({ timeoutMs: 30_000, beforeImageBase64: "frame-before-1" })
    );
    expect(sidecar.assessWithProviderVision).toHaveBeenNthCalledWith(
      2,
      "anthropic",
      "claude-sonnet",
      expect.objectContaining({ objectiveRevision: 1, generation: 3 }),
      expect.stringContaining("Original after screenshot attached to this request: true"),
      "frame-verify-2",
      expect.objectContaining({ timeoutMs: 30_000, beforeImageBase64: "frame-before-2" })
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
    const initialPlanner = (sidecar.nextTaskAction as any).getMockImplementation();
    (sidecar.nextTaskAction as any).mockImplementationOnce(async (...args: any[]) => {
      const decision = await initialPlanner(...args);
      setAttachedTab("tab-other");
      return decision;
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
  it("discards a planned action after its browser profile changes and reobserves the task profile", async () => {
    const { sidecar, deps, execute, setAttachedProfile } = setup([
      click,
      { ...finish, value: "Hospedagens" }
    ]);
    const initialPlanner = (sidecar.nextTaskAction as any).getMockImplementation();
    (sidecar.nextTaskAction as any).mockImplementationOnce(async (...args: any[]) => {
      const decision = await initialPlanner(...args);
      setAttachedProfile("profile-other");
      return decision;
    });

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Abra Passagens",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(execute).not.toHaveBeenCalled();
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "Browser tab changed before action execution"
    );
    expect((deps.browserManager as any).attachToTab).toHaveBeenCalledWith("tab-test");
    expect((sidecar.observeTask as any).mock.calls.every((call: any[]) => call[1].profileId === "profile-test")).toBe(true);
  });
  it("discards an action whose provenance points at a different page origin", async () => {
    const { sidecar, deps, execute } = setup([click]);
    (sidecar.nextTaskAction as any).mockImplementationOnce(async () => ({
      kind: "action",
      action: { actionId: "action-1", actionType: "click", targetId: 10 },
      profileId: "profile-test",
      tabId: "tab-test",
      pageOrigin: "https://attacker.example",
      observedAtMs: Date.now(),
      observationFingerprint: "b".repeat(64),
      objectiveRevision: 1,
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
        model: "gemma4:12b",
        recoveryModel: "gemma4:31b-cloud"
      },
      {
        provider: "ollama",
        endpoint: "https://ollama.example",
        model: "gemma4:12b",
        recoveryModel: "gemma4:31b-cloud"
      }
    ]);
  });
  it("uses the pre-execution Laya gate to defer an unready target without executing it", async () => {
    const { sidecar, deps, execute } = setup([
      click,
      { ...finish, value: "Hospedagens Passagens" }
    ]);
    const evaluate = vi.fn(async ({ gate }: any) => ({
      applied: true,
      effectiveBranch:
        gate === "completion-triage"
          ? "structured_sufficient"
          : gate === "intent-route"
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
      if (gate === "completion-triage") return { applied: true, effectiveBranch: "structured_sufficient" };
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
        kind: "action",
        action: { actionId: "action-1", actionType: "click", targetId: 10 },
        profileId: "profile-test",
        tabId: "tab-test",
        pageOrigin: "https://example.com",
        observedAtMs: Date.now(),
        observationFingerprint: "a".repeat(64),
        objectiveRevision: 1,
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
  it("executes model-selected actions without adding widget-specific branches", async () => {
    const { sidecar, deps, execute, setPage, setMarks } = setup([
      { action: "type", thought: "Enter origin", target_id: 10, value: "Rio de Janeiro" },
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
    const originalEvaluate = (deps.browserManager!.evaluate as any).getMockImplementation();
    (deps.browserManager!.evaluate as any).mockImplementation(async (expression: any) => {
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
    expect(sidecar.discardTaskAction).not.toHaveBeenCalled();
    const finalFields = (sidecar.observeTask as any).mock.calls.at(-1)?.[1].fields as Array<{
      id: string;
      value: string;
    }>;
    expect(finalFields.find((field) => field.id === "origin")?.value).toBe("Rio de Janeiro, RJ");
    expect(finalFields.find((field) => field.id === "destination")?.value).toBe("São Paulo, SP");
  });

  it("reports an action with no observed effect and follows the next model decision", async () => {
    const { sidecar, deps, execute, setPage, setMarks } = setup([
      { action: "type", thought: "Check whether the current control accepts this input", target_id: 10, value: "query" },
      { action: "click", thought: "Try the other observed control", target_id: 11 },
      { action: "finish", thought: "The page confirms the request", target_id: null, value: "Visible result confirmed" }
    ]);
    execute
      .mockImplementationOnce(async () => undefined)
      .mockImplementationOnce(async () => setPage("Visible result confirmed"));
    setMarks([
      { id: 10, tagName: "x-entry", role: "custom-entry", text: "First control", rect: { x: 0, y: 0, width: 20, height: 20 }, center: { x: 10, y: 10 } },
      { id: 11, tagName: "section", role: "region", text: "Second control", rect: { x: 20, y: 0, width: 20, height: 20 }, center: { x: 30, y: 10 } }
    ]);

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Reach the result visible on the current page.",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(execute).toHaveBeenCalledTimes(2);
    const firstResult = JSON.parse((sidecar.recordTaskActionResult as any).mock.calls[0][3]);
    expect(firstResult).toMatchObject({ action: "type", executionStatus: "succeeded", pageChanged: false });
    expect(sidecar.setTaskStrategy).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("LATEST RECOVERY FEEDBACK:")
    );
    expect((sidecar.observeTask as any).mock.calls.map((call: any[]) => call[1].generation)).toEqual([1, 2, 3]);
  });

  it("discards a stale planned action when the user guides the active task", async () => {
    const { sidecar, deps, execute, setPage } = setup([
      click,
      { action: "finish", thought: "The visible result satisfies the request", target_id: null, value: "Visible result confirmed" }
    ]);
    setPage("Visible result confirmed");
    const guidance: string[] = [];
    const initialPlanner = (sidecar.nextTaskAction as any).getMockImplementation();
    (sidecar.nextTaskAction as any).mockImplementationOnce(async (...args: any[]) => {
      const decision = await initialPlanner(...args);
      guidance.push("Use the visible result as confirmation.");
      return decision;
    });

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Reach the result visible on the current page.",
      reasoning: {} as any,
      deps,
      sidecar,
      takeUserGuidance: () => guidance.splice(0)
    });

    expect(result.success, result.reply).toBe(true);
    expect(execute).not.toHaveBeenCalled();
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "User guidance arrived while the action was being planned"
    );
    expect(sidecar.setTaskStrategy).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("Use the visible result as confirmation.")
    );
    expect(sidecar.recordTaskIntervention).toHaveBeenCalledWith(
      expect.any(String),
      "human",
      "unchanged"
    );
    const taskIds = (sidecar.observeTask as any).mock.calls.map((call: any[]) => call[0]);
    expect(new Set(taskIds).size).toBe(1);
  });

  it("surfaces a global budget suspension without turning it into a help request", async () => {
    const { sidecar, deps } = setup([]);
    const progress = vi.fn();
    deps.progress = progress;
    (sidecar.nextTaskAction as any).mockResolvedValueOnce({
      kind: "suspended",
      state: {
        task_id: "task-test",
        status: "Suspended",
        step_count: 1,
        active_url: "https://example.com",
        last_action: null,
        error_message: null,
        suspension_reason: "global_action_budget"
      }
    });

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Search and inspect the result",
      reasoning: {} as any,
      deps,
      sidecar,
      globalActionBudget: 1
    });

    expect(result).toMatchObject({ success: false, suspended: true, mode: "suspended" });
    expect(result.reply).toContain("checkpoint permanece disponível");
    expect(sidecar.requestTaskHelp).not.toHaveBeenCalled();
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({
      type: "suspended",
      objective: "Search and inspect the result",
      reason: "global_action_budget"
    }));
  });

  it("resumes a suspended task with the same identity, objective revision and observation generation", async () => {
    const { sidecar, deps } = setup([]);
    (sidecar.nextTaskAction as any).mockResolvedValueOnce({
      kind: "suspended",
      state: {
        task_id: "task-checkpoint",
        status: "Suspended",
        step_count: 7,
        active_url: "https://example.com",
        last_action: null,
        error_message: null,
        suspension_reason: "global_action_budget"
      }
    });

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Continue",
      resumeTaskId: "task-checkpoint",
      resumeObjective: "Search and inspect the result",
      resumeStrategy: "Prior attempt entered the query; submission is still unverified.",
      reasoning: {} as any,
      deps,
      sidecar
    });

    expect(result).toMatchObject({ suspended: true, taskId: "task-checkpoint" });
    expect(sidecar.startTask).not.toHaveBeenCalled();
    expect(sidecar.resumeTask).toHaveBeenCalledWith(
      "task-checkpoint",
      { profileId: "profile-test", tabId: "tab-test" },
      1_000
    );
    expect(sidecar.observeTask).toHaveBeenCalledWith("task-checkpoint", expect.objectContaining({ generation: 12 }));
    expect(sidecar.classifyInstruction).not.toHaveBeenCalled();
  });

  it("reviews verified progress at the soft action budget and continues without asking for help", async () => {
    const { sidecar, deps, execute } = setup([
      { action: "type", thought: "Check whether the visible field accepts this query", target_id: 10, value: "query" },
      { action: "finish", thought: "The current page confirms the result", target_id: null, value: "Passagens" }
    ]);
    const progress = vi.fn();
    deps.progress = progress;
    execute.mockImplementationOnce(async () => undefined);
    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Reach the result visible on the current page.",
      reasoning: {} as any,
      deps,
      sidecar,
      maxSteps: 1
    });

    expect(result.success, result.reply).toBe(true);
    expect(sidecar.requestTaskHelp).not.toHaveBeenCalled();
    expect(progress).not.toHaveBeenCalledWith(expect.objectContaining({ type: "waitingForHelp" }));
    expect(sidecar.setTaskStrategy).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("Soft action budget 1 reached")
    );
    expect(sidecar.assessTaskEffect).toHaveBeenCalledTimes(1);
    const taskIds = (sidecar.observeTask as any).mock.calls.map((call: any[]) => call[0]);
    expect(new Set(taskIds).size).toBe(1);
  });

  it("pauses for a human page intervention, reconciles it, and resumes the same task", async () => {
    const { sidecar, deps, execute, setPage } = setup([
      click,
      { action: "finish", thought: "The user completed the pending step", target_id: null, value: "User changed the page" }
    ]);
    let interaction = { sequence: 0, lastAt: 0, origin: "human" as const };
    const initialPlanner = (sidecar.nextTaskAction as any).getMockImplementation();
    (sidecar.nextTaskAction as any).mockImplementationOnce(async (...args: any[]) => {
      const decision = await initialPlanner(...args);
      interaction = { sequence: 1, lastAt: 0, origin: "human" };
      setPage("User changed the page");
      return decision;
    });

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Reach the result on the page.",
      reasoning: {} as any,
      deps,
      sidecar,
      getHumanInteraction: () => interaction
    });

    expect(result.success, result.reply).toBe(true);
    expect(execute).not.toHaveBeenCalled();
    expect(sidecar.pauseTask).toHaveBeenCalledTimes(1);
    expect(sidecar.discardTaskAction).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "action-1",
      "Human interaction invalidated the planned action"
    );
    expect(sidecar.recordTaskIntervention).toHaveBeenCalledWith(expect.any(String), "human", "changed");
    expect(sidecar.observeTask).toHaveBeenCalledTimes(2);
    const taskIds = (sidecar.observeTask as any).mock.calls.map((call: any[]) => call[0]);
    expect(new Set(taskIds).size).toBe(1);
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

  it("escalates a valid but uncertain local effect assessment to the reasoning controller", async () => {
    const { sidecar, deps, execute } = setup([click]);
    const reasoning = {
      chat: vi.fn(async ({ messages }: any) => {
        const prompt = String(messages?.[0]?.content ?? "");
        if (prompt.includes("TASK COMPLETION ASSESSMENT")) {
          return { response: JSON.stringify({
            status: "complete",
            completed: true,
            quote: "Busca de voos",
            confidence: 0.97,
            evidence: ["page_after"],
            explanation: "The requested delivery is visible."
          }) };
        }
        return { response: JSON.stringify({
          effect: "uncertain",
          impact: "uncertain",
          evidence: ["before_page", "after_page"],
          uncertainty: "The local model cannot determine whether the action had its expected effect."
        }) };
      })
    };
    (sidecar.planWithProvider as any).mockImplementation(async () => JSON.stringify({
      effect: "confirmed",
      impact: "nonblocking",
      evidence: ["before_page", "after_page"],
      uncertainty: null
    }));

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Open Passagens",
      reasoning: reasoning as any,
      planner: { provider: "anthropic" },
      plannerModel: "reasoning-controller-large",
      actionPlannerModel: "action-model-small",
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(sidecar.planWithProvider).toHaveBeenCalledWith(
      "anthropic",
      "reasoning-controller-large",
      expect.any(Array),
      expect.objectContaining({ schema: expect.any(Object), timeoutMs: 90_000 })
    );
    expect(sidecar.assessTaskEffect).toHaveBeenCalledWith(expect.objectContaining({
      effect: "confirmed",
      assessor: "external_reasoning"
    }));
  });

  it("escalates an inconclusive local task-completion assessment to the reasoning controller", async () => {
    const { sidecar, deps, execute } = setup([click]);
    const reasoning = {
      chat: vi.fn(async ({ messages }: any) => {
        const prompt = String(messages?.[0]?.content ?? "");
        if (prompt.includes("TASK COMPLETION ASSESSMENT")) {
          return { response: JSON.stringify({
            status: "uncertain",
            completed: false,
            quote: null,
            confidence: 0.42,
            evidence: ["page_after"],
            explanation: "The local model cannot determine whether the requested delivery is present."
          }) };
        }
        return { response: JSON.stringify({
          effect: "confirmed",
          impact: "nonblocking",
          evidence: ["before_page", "after_page"],
          uncertainty: null
        }) };
      })
    };
    (sidecar.planWithProvider as any).mockImplementation(async () => JSON.stringify({
      status: "complete",
      completed: true,
      quote: "Busca de voos",
      confidence: 0.98,
      evidence: ["page_after"],
      explanation: "The current page contains the requested delivery."
    }));

    const result = await runBrowserTask({
      browserScope: { profileId: "profile-test", tabId: "tab-test" },
      instruction: "Open Passagens",
      reasoning: reasoning as any,
      planner: { provider: "anthropic" },
      plannerModel: "reasoning-controller-large",
      actionPlannerModel: "action-model-small",
      deps,
      sidecar
    });

    expect(result.success, result.reply).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(sidecar.planWithProvider).toHaveBeenCalledWith(
      "anthropic",
      "reasoning-controller-large",
      expect.any(Array),
      expect.objectContaining({ schema: expect.any(Object), timeoutMs: 90_000 })
    );
    expect(sidecar.assessTaskCompletion).toHaveBeenCalledWith(expect.objectContaining({
      status: "complete",
      completed: true,
      assessor: "external_reasoning"
    }));
  });
});

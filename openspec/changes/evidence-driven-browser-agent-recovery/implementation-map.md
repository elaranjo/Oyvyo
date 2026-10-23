# Implementation and Ownership Map

Snapshot taken before applying this change. OpenSpec task checkboxes are planning metadata; implementation is considered present only where current source and tests prove it.

## Production path and owners

| Stage | Current production path | Owner and boundary | Existing evidence |
| --- | --- | --- | --- |
| Chat entry and model selection | `src/main/chat.ts` → `runBrowserTask` | Selects task path, provider/model configuration, browser scope and UI lifecycle. It must not independently declare the task complete. | `src/tests/chat_rust_authority_contract.test.ts`; `src/tests/chat_abort_and_ui_feedback.test.ts` |
| Browser observation and execution | `src/core/browser_task_runtime.ts`, `src/core/browser_manager.ts`, executor in `src/ai/assistant_response.ts` | Electron captures/normalizes observations, obtains model proposals/assessments, executes only sidecar-authorized actions and reports results. It is an adapter/orchestrator, not the final task-state authority. | `src/tests/browser_task_runtime.test.ts`; `src/tests/browser_manager.test.ts` |
| Task state, action policy and final assessments | `crates/oyvyo-agent-sidecar/src/main.rs` → `AgentService`; `crates/oyvyo-core/src/{runtime,state,types}.rs` | Rust owns task checkpoint, action authorization, observation correlation, effect/completion acceptance, recovery counters, assistance/suspension state and terminal transitions. | Sidecar unit tests, core transition/contract tests; `src/tests/rust_sidecar_client.test.ts` |
| Wire contract | `crates/oyvyo-agent-sidecar/src/protocol.rs`, `src/core/rust_sidecar_client.ts` | Negotiates capabilities, bounds payloads and correlates responses; credentials stay outside JSONL. | Protocol contract tests in both languages |
| Reasoning providers and visual assessment | `crates/oyvyo-agent-sidecar/src/providers.rs`; `src/core/browser_task_runtime.ts` | Sidecar adapters send configured text/image requests. Browser runtime supplies the current evidence and accepts only correlated output. | Provider mock-server and `browser_task_runtime` visual tests |
| Triage and local visual grounding | `src/ai/decision_gate.ts`, `src/ai/local_models.ts`, `src/ai/embedded_models.ts` | Laya selects an evidence path; ShowUI/local grounding may locate controls. Neither can confirm the task outcome by itself. | `src/tests/visual_critic.test.ts`, `src/tests/laya_replay.test.ts` |
| Human activity and UI | `src/main/tabs.ts`, `src/ui/ChatPanel.tsx`, `src/ui/App.tsx`, `src/ui/i18n.tsx` | Reports interaction origin, displays wait/help/suspension and releases the UI lock; user activity invalidates stale plans. | `src/tests/chat_abort_and_ui_feedback.test.ts`; runtime intervention tests |
| Verified experience | `crates/oyvyo-core/src/memory.rs`, sidecar persistence | Reuses sanitized verified outcomes as contextual hypotheses; no raw screenshots or page/form content are required. | Core memory tests |

`assistant_response.ts` still contains legacy assistant helpers and prompt recovery code, but the production browser task route is guarded by the Rust-authority integration test. Any remaining direct help/completion branch on that route must be removed or reduced to an adapter response during integration.

## Existing change crosswalk

| Existing change | Snapshot | Reuse or supersession in this change |
| --- | --- | --- |
| `unify-agent-verification-and-recovery` | 17/53 tasks checked. Its completed contract, effect-transition and intervention work already exists in the current source tree and is covered by passing Rust/TypeScript tests listed below. | Reuse completed contract/transition work. New tasks 2–3 and 8–10 close correlation, visual routing, recovery, privacy and end-to-end gaps. Do not create another effect verifier or second task owner. Remaining requirements are integrated into groups 4–10. |
| `agent-proactive-task-completion` | 0/35 tasks checked, although the current tree contains goal assessment, partial-input regression tests, intervention and proactive completion code. | Audit implementation against evidence, then map it to groups 2, 4–10. The unchecked state is not proof that code is absent; the separate change must not own a second completion loop. |
| `adaptive-agent-recovery-and-collaboration` | 19/19 tasks checked and status complete. | Reuse its existing recovery/intervention structures; extend only where the new acceptance matrix finds a contract gap. |

The new change is the integration owner. Existing OpenSpec files remain historical input until their tasks are reconciled against the same evidence; applying this change must not blindly duplicate their pending task text.

## Baseline evidence

- `npm run typecheck` passed.
- Focused Vitest baseline passed: 5 files, 89 tests, including `browser_task_runtime`, `rust_sidecar_client`, `chat_abort_and_ui_feedback`, `chat_rust_authority_contract` and `visual_critic`.
- `cargo test -p oyvyo-core -p oyvyo-agent-sidecar` passed with local loopback permission: 89 sidecar tests passed, 1 ignored because the pinned 1.7 GB Laya bundle is unavailable; 32 core tests passed.
- The first default-sandbox Rust run failed only in tests that bind local sockets (`Operation not permitted`); the same suite passed when run with the required permission.

## Confirmed gap before this application

`src/core/browser_task_runtime.ts` selected `actionPlannerModel` before `plannerModel` for effect/completion verification, and text assessments escalated only on thrown/invalid local output. A well-formed `uncertain` local response did not reach the configured reasoning controller. New regression tests exposed both cases. The implementation now prefers the configured controller and escalates valid-but-inconclusive text assessments; `browser_task_runtime.test.ts` verifies the routed model and accepted result.

Provider-mock coverage is supplemented by real evaluations against a local Ollama server using only synthetic fixtures. No user page, personal data, or screenshot was sent to a cloud destination during this application; Anthropic/Gemini remain mock-tested only.

## Evidence after application

The implementation now uses the Rust sidecar as the single task-state authority. The browser runtime supplies current observations, receives authorized proposals, reports execution and evidence separately, and asks reasoning models to assess effect and delivery. Laya remains triage-only; ShowUI remains grounding-only. Provider adapters transport original screenshots when visual reasoning is required.

Recovery budgets have two scopes: lifetime attempt/inference counters and the global action budget stay cumulative for the task; a human instruction to continue may open a fresh, bounded inference-recovery round. It does not replace the task, checkpoint, goal or attempt history. This distinction is covered by `human_guidance_reopens_recovery_budget_without_erasing_attempt_history` and the runtime guidance-resumption test.

The focused evidence and model-evaluation outcomes are recorded in [acceptance-evidence.md](acceptance-evidence.md). The ordinary controlled search was delivered in three real-model runs. The nonstandard autocomplete holdout was not solved by the tested embedded/configured model pair; it exhausted bounded recovery, resumed after user guidance, and never reported success without a submitted form and visible results. This is a documented model limitation, not a widget-specific runtime branch.

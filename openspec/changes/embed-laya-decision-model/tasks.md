## 1. Dependency and Artifact Foundation

- [x] 1.1 Audit the selected Node/ONNX Laya runtime and model artifacts for Node 20/Electron compatibility, license, transitive native dependencies and published checksums; record the accepted versions and sources in a model manifest and verify the manifest is covered by a unit test.
- [x] 1.2 Add exact/pinned runtime dependencies and lockfile changes without altering the existing Qwen2-VL or generative provider dependencies; verify `npm install` and `npm run typecheck` succeed.
- [x] 1.3 Define the pinned English ONNX checkpoint artifact set, expected byte sizes, hashes, cache layout and license notice; verify a manifest test rejects an unknown variant or missing integrity metadata and documents multilingual support as unavailable until a verified ONNX bundle exists.

## 2. Typed Decision Contract

- [x] 2.1 Add strongly typed `DecisionClient` request/result contracts for `choice`, `score` and `noul`, including model identity, confidence, probabilities and latency; verify compile-time fixtures and contract unit tests cover every primitive.
- [x] 2.2 Implement strict runtime validation for questions and backend responses, including finite normalized probabilities and membership of `choice` outputs; verify malformed, out-of-range and unknown-option fixtures all become typed validation errors.
- [x] 2.3 Implement the `DecisionGate` mode, threshold, timeout, abort and `defer` semantics independently of the Laya backend; verify fake-client tests cover `off`, `shadow`, `active`, low confidence, timeout, cancellation and backend failure.
- [x] 2.4 Implement a circuit breaker for consecutive inference failures with bounded recovery; verify tests prove it skips calls while open and returns to half-open/closed without blocking the legacy path.

## 3. Compact State and Safety Boundaries

- [x] 3.1 Define versioned state schemas for `pre-execution`, `post-observation` and `loop-recovery`, with only the fields and closed branches specified in design.md; verify snapshot tests keep each payload inside the configured token/character budget.
- [x] 3.2 Implement state sanitization that removes credentials, sensitive form values, raw screenshots, full page content and unbounded history before inference; verify adversarial fixtures do not expose marked secrets or image data.
- [x] 3.3 Implement output-to-branch mapping that cannot create or mutate `ActionCommand`, alter risk, authorize actions or assert success without reconciled evidence; verify injection-like and unauthorized outputs resolve to `defer`.
- [x] 3.4 Enforce `instructionLanguage: 'en'` at the decision contract and adapter boundary, keeping browser/user state separate from operational instructions; verify non-English requests are rejected before inference.

## 4. Local Laya Runtime

- [x] 4.1 Implement the in-process Node/ONNX adapter behind `DecisionClient`, with lazy loading, serialized inference and explicit unload; verify it matches committed reference fixtures from the Laya implementation within the documented numeric tolerance.
- [x] 4.2 Implement download, cancellation, temporary-file handling, atomic promotion, cache reuse and size/hash verification for model artifacts; verify tests cover successful download, cancellation, interrupted download, corrupt cache and cache hit.
- [x] 4.3 Expose lifecycle states for unavailable, downloading, verifying, loading, ready, unloading and error; verify state-transition tests reject illegal transitions and retain actionable error codes.
- [x] 4.4 Measure main-process responsiveness and warm/cold inference latency with the supported Electron runtime; if inference exceeds the event-loop budget, move execution to a worker thread and verify the responsiveness test passes.

## 5. Settings, IPC and User Controls

- [x] 5.1 Extend persisted settings with Laya mode (`off`, `shadow`, `active`), checkpoint and per-gate thresholds using backward-compatible defaults; verify migrations preserve existing profiles and default to `off`.
- [x] 5.2 Add sender-scoped IPC/preload APIs for status, download, cancellation, enablement and unload without exposing filesystem paths or arbitrary model URLs; verify forged or invalid IPC payloads are rejected.
- [x] 5.3 Add settings UI for model size/source, download progress, lifecycle/error state, mode and thresholds, clearly distinguishing shadow from active behavior; verify component tests cover first activation, cancellation, corrupt artifact and disabling/unloading.
- [x] 5.4 Wire runtime construction and disposal into the Electron bootstrap without changing controller/Qwen2-VL registration; verify startup tests show no Laya load in `off` mode and clean disposal after shutdown.

## 6. Agent Loop Integration

- [x] 6.1 Inject the optional `DecisionGate` into the agent interaction dependencies while preserving the existing decision functions as explicit fallbacks; verify current agent-loop tests pass unchanged with no gate supplied.
- [x] 6.2 Add the `pre-execution` gate after structured controller output and before command validation/authorization; verify each allowed branch routes correctly and no branch bypasses validation or permission checks.
- [x] 6.3 Add the `post-observation` gate after tool evidence and step reconciliation; verify `complete` is rejected without confirmed criteria and `retry` never duplicates a mutating action implicitly.
- [x] 6.4 Add the `loop-recovery` gate around repeat/failed-correction handling while retaining hard round, retry and time limits; verify `abort`, `observe_more`, `request_replan` and `defer` all terminate or continue with the expected bounded behavior.
- [x] 6.5 Ensure model unload, timeout, cancellation and circuit-breaker transitions during a task fall back once without losing the active plan or advancing progress; verify integration tests cover failures at all three gate points.

## 7. Shadow Evaluation and Observability

- [x] 7.1 Emit sanitized decision events containing gate, proposed/effective branch, confidence, threshold, latency, variant and fallback reason, excluding raw state and page/user content; verify log-capture tests fail if sentinel secrets appear.
- [x] 7.2 In `shadow` mode, run the Laya decision but always execute the legacy branch and record agreement/disagreement; verify identical browser commands and terminal results between `off` and `shadow` across the replay suite.
- [x] 7.3 Build replay fixtures for successful navigation, ambiguous target, inconclusive verification, retry, recovery, sensitive action and repeated loop; verify the suite reports coverage, selective accuracy, disagreement and latency per gate.
- [x] 7.4 Define and encode conservative promotion thresholds for enabling `active` in tests/documentation; verify active-mode evaluation fails closed to `defer` when required quality or confidence criteria are not met.

## 8. Regression, Documentation and Release Readiness

- [x] 8.1 Add regression tests proving controller model selection, Qwen2-VL visual scouting, permission policy and legacy loop behavior are unchanged when Laya is off; verify the focused regression suite passes.
- [x] 8.2 Add end-to-end tests for first download, shadow execution, active high-confidence branching, low-confidence fallback and mid-task backend failure using deterministic model doubles; verify no test requires network access.
- [x] 8.3 Document architecture, privacy boundaries, disk/memory expectations, cache location, modes, rollback and diagnostics in the project docs; verify all documented settings and IPC names match the implemented API.
- [x] 8.4 Run `npm run typecheck`, `npm test`, `npm run build` and `openspec validate embed-laya-decision-model --strict`; resolve all failures and record the supported-platform smoke-test results before marking the change ready to archive.

## 1. Native Rust Vector & AXNode Grounding

- [x] 1.1 Implement semantic token similarity and batch ranking structures in `crates/oyvyo-core/src/lib.rs` and verify with `cargo test` inside `crates/oyvyo-core`.
- [x] 1.2 Expose N-API function `rank_ax_nodes_by_relevance` in `crates/oyvyo-core` and verify compilation via `npm run build:core`.
- [x] 1.3 Connect native ranking to `AccessibilityTreeExtractor` in `src/ai/accessibility_tree.ts` and verify node resolution tests pass.

## 2. Fast Decision Gate & Guardrail Evaluation

- [x] 2.1 Add precondition and obstacle/modal evaluation methods to `DecisionGate` in `src/ai/decision_gate.ts` and verify with unit tests.
- [x] 2.2 Implement latency bounding (<100ms) and automatic circuit breaker escalation to primary LLMs in `src/ai/decision_gate.ts`.
- [x] 2.3 Integrate `DecisionGate` pre-execution hooks into `ActionAgent` in `src/agents/action_agent.ts`.

## 3. Hierarchical Macro-Actions & Runtime Pipeline

- [x] 3.1 Extend `SpecStep` and `ActionCommand` definitions in `src/agents/agent_loop_runtime.ts` to support composite action chunks.
- [x] 3.2 Implement fast-path sub-action iteration in `agent_loop_runtime.ts` with instant local precondition checks.
- [x] 3.3 Add state drift detection and automatic chunk pause/replan triggering on DOM mismatch.

## 4. Integration & Benchmarking

- [x] 4.1 Create an end-to-end synthetic form-fill benchmark test measuring total step latency under 50ms.
- [x] 4.2 Run full test suite (`npm test`) and verify all existing tests pass without regressions.

## Subsequent consolidation — 2026-10-29

The original implementation checkboxes record historical delivery, not proof of real sub-50ms inference. The synthetic ranking/gating fixture now exercises the active command executor; the retired TypeScript loop and native-addon-era assumptions are removed by `consolidate-agent-architecture`.

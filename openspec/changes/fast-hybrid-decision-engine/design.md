> Historical design: the sub-50ms claims below were not demonstrated by real inference. On 2026-10-29, `consolidate-agent-architecture` retired the Node/N-API-era helpers and reclassified the mocked benchmark as `src/tests/accessibility_decision_synthetic.test.ts`. Use real browser/model measurements for performance claims; retain this document as design history.

## Context

See `proposal.md` for motivation.
Currently, browser automation loops in Aether-Browser evaluate actions via external LLM calls or multi-second reasoning cycles. However, `crates/oyvyo-core` already provides high-speed native Rust normalization for accessibility nodes (`NativeAXNode`), and `src/ai/decision_gate.ts` provides a structured client interface (`DecisionGate` / Laya) for fast local System-1 decisions. This design connects these layers into a cohesive sub-50ms execution engine.

## Goals / Non-Goals

**Goals:**
- Provide sub-10ms semantic grounding of natural language targets to `NativeAXNode` in Rust.
- Provide sub-25ms local precondition and guardrail evaluation via `DecisionGate` (Laya / ONNX).
- Enable deterministic macro-action execution (action chunks) in `agent_loop_runtime.ts` without intermediate LLM round-trips.
- Ensure 100% reliable fallback and escalation to cloud LLMs on edge cases or confidence < 0.90.

**Non-Goals:**
- Training full end-to-end Diffusion Action Policies or World Models from scratch for open-ended web browsing (deferred to specialized offline datasets).
- Eliminating cloud LLMs entirely; high-level planning and visual ambiguity resolution still utilize primary models.

## Decisions

### 1. Native Vector Scoring in Rust Core (`crates/oyvyo-core`)
- **Decision**: Implement tokenization and cosine similarity / embedding scoring over `NativeAXNode` attributes (role, name, value, description) directly in Rust using N-API.
- **Rationale**: Eliminates JavaScript GC pressure and DOM string serialization overhead, completing node resolution in <5ms.
- **Alternatives Considered**: Node.js embedding computation (adds event loop latency) or Python sidecar (unacceptable IPC overhead).

### 2. Multi-tier Local Decision Gating (`src/ai/decision_gate.ts`)
- **Decision**: Position `DecisionGate` as an active pre-execution and post-observation gate in the agent loop.
- **Rationale**: Allows instant detection of blockers (e.g. cookie modals, disabled buttons) in 15-25ms.
- **Alternatives Considered**: Prompting cloud LLM for binary yes/no questions (adds 1500ms latency per step).

### 3. Hierarchical Macro-Action Chunking (`src/agents/agent_loop_runtime.ts`)
- **Decision**: Extend `SpecStep` and the runtime loop to handle composite action sequences (e.g. form fields, search submissions) in a single fast-path pass.
- **Rationale**: Reduces 5-step form filling from ~10 seconds down to ~200ms total.
- **Alternatives Considered**: Single-step micro-decisions via LLM.

### 4. Circuit-Breaker and Confidence Fallback
- **Decision**: Enforce a strict confidence threshold ($\ge 0.90$) and a 100ms timeout for local decisions. If violated, automatically escalate to primary LLM.
- **Rationale**: Guarantees zero regression in task success rate on complex or unseen web layouts.

## Risks / Trade-offs

- **[Risk] State drift during macro-action chunk execution** → *Mitigation:* Local precondition checks run before each micro-action; any unexpected DOM mutation immediately aborts the chunk and triggers re-observation.
- **[Risk] Native binary cross-compilation complexity** → *Mitigation:* Keep the native vector scoring lightweight without requiring heavy external GPU dependencies in `crates/oyvyo-core`.
- **[Risk] False positives on ambiguous buttons with identical names** → *Mitigation:* Incorporate bounding box proximity and hierarchical DOM depth into scoring weights.

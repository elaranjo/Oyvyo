## Why

LLM-based web agents currently experience high latency (1 to 4 seconds per step) and high cloud API costs for routine, deterministic web interactions (such as filling form fields, clicking confirmed buttons, and dismissing known popups).
To achieve high-performance automation with sub-50ms step latency, this change introduces a fast neuro-symbolic decision engine combining native Rust AXNode grounding, local decision gates (Laya / ONNX), and hierarchical macro-action execution (HTN / action chunking).

## What Changes

- **Fast Local Decision Routing**: Leverage local System-1 classification (`DecisionGate` + Laya / SLM) to evaluate pre-conditions, form validity, and anomalies in under 25ms.
- **Native Semantic AXNode Grounding in Rust**: Implement ONNX/vector scoring inside `crates/oyvyo-core` to match target descriptions to accessibility tree nodes in <10ms, eliminating CSS selector hallucinations and LLM roundtrips.
- **Hierarchical Task & Macro-Action Execution**: Add support for deterministic sub-routines (action chunking, e.g. multi-field form fill) in `agent_loop_runtime.ts` executing consecutively without per-step cloud LLM latency.
- **Escalation & Safety Fallback**: Seamlessly escalate to cloud LLMs (Gemini / Anthropic / OpenAI) only on low confidence (<0.9), unexpected DOM structural drift, or complex visual ambiguity.

## Capabilities

### New Capabilities
- `fast-decision-gate`: High-speed local decision gate, precondition evaluation, and confidence routing for browser actions.

### Modified Capabilities
- `ephemeral-element-grounding`: Introduces native Rust vector-based scoring and node ranking over ephemeral accessibility tree snapshots.
- `agent-loop-runtime`: Adds hierarchical macro-action chunking and deterministic sub-step progression with fast local verification.

## Impact

- `crates/oyvyo-core`: Native Rust module extended with ONNX runtime / fast embedding scoring for `NativeAXNode`.
- `src/ai/decision_gate.ts` and `src/ai/laya_client.ts`: Integrated into active loop execution paths for fast-path gating.
- `src/agents/agent_loop_runtime.ts` and `src/agents/action_agent.ts`: Support for macro-action pipelines and batch action dispatching.

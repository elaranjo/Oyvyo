## Purpose

Provides a high-speed local decision gate (<50ms) for browser agents that evaluates preconditions, checks guardrails, validates action completion, and decides whether to continue deterministic sub-routines or escalate to cloud LLMs.

## ADDED Requirements

### Requirement: Local Precondition and Guardrail Evaluation
The system SHALL evaluate page preconditions, obstacle presence (such as cookie banners or unexpected overlays), and action readiness using local decision scoring with sub-50ms latency.

#### Scenario: Blocking overlay detected locally
- **WHEN** a local decision gate evaluates the page state before executing a form action and detects an active modal overlay with confidence >= 0.90
- **THEN** the runtime branches immediately to dismiss the overlay or re-route without making a cloud LLM call

#### Scenario: Precondition met with high confidence
- **WHEN** a local decision gate evaluates a step precondition (e.g. input is enabled and visible) with confidence >= 0.90
- **THEN** the runtime immediately proceeds to execute the planned action directly

### Requirement: Escalation and Fallback Routing
The system SHALL route decisions to a cloud or primary LLM whenever local confidence falls below the active threshold or when an unhandled state anomaly occurs.

#### Scenario: Low confidence decision escalation
- **WHEN** local decision confidence is below the configured threshold (< 0.90) or returns an inconclusive classification
- **THEN** the runtime falls back to the full context cloud LLM prompt for resolution

#### Scenario: Circuit breaker trip on local model failure
- **WHEN** consecutive local decision evaluations fail or timeout past the allocated deadline (e.g. 100ms)
- **THEN** the system trips the decision gate circuit breaker and temporarily routes all subsequent phase decisions directly to the primary LLM

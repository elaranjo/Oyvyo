## ADDED Requirements

### Requirement: Hierarchical Macro-Action Chunking
The runtime SHALL support hierarchical macro-actions (action chunks) consisting of structured, multi-step command sequences executed deterministically without intermediate cloud LLM consultations.

#### Scenario: Multi-field form chunk execution
- **WHEN** a planned task step specifies a composite macro-action (e.g. fill name, fill email, click checkbox)
- **THEN** the runtime executes the sequence in continuous progression, evaluating local preconditions before each sub-action without triggering round-trips to the primary LLM

#### Scenario: Sub-action anomaly interruption
- **WHEN** an unexpected state change or failure occurs during a sub-action in the macro-action chunk
- **THEN** the runtime immediately pauses the remaining chunk sequence, captures fresh observation evidence, and escalates to the primary planner for replanning

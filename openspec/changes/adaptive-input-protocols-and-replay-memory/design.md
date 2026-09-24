## Context

Modern rich web interfaces implement comboboxes, floating suggestions, and custom datepickers that decouple visual appearance from traditional HTML inputs. Furthermore, users frequently revisit domains (e.g. flight portals, corporate intranets, stores) with repetitive multi-step workflows.

See `proposal.md` for motivation and `specs/` for behavioral requirements.

## Goals / Non-Goals

**Goals:**
- Extract WAI-ARIA comboboxes (`role="combobox"`, `aria-autocomplete`, `aria-haspopup="listbox"`) and calendar grids (`role="grid"`, `.datepicker`) in `PageUnderstandingService`.
- Structure the agent prompt with standard WAI-ARIA input protocols (2-tempo combobox filling: text query -> listbox selection; datepicker cell targeting).
- Enable episodic in-context learning via `SessionMemoryL2` / `LayaReplayTracker`: automatically record successful multi-step task trajectories and inject matching domain workflow demonstrations on future sessions.
- Provide privacy-aware dataset export helpers to prepare training datasets for future SLM (Laya) offline fine-tuning.

**Non-Goals:**
- Retraining neural model weights locally at runtime (in-context zero-weight retrieval is used instead).
- Hardcoding domain-specific selectors for individual websites.

## Decisions

### 1. WAI-ARIA Standard Semantic Extraction over Custom CSS Heuristics
- **Decision:** Use standard ARIA roles (`role="combobox"`, `role="listbox"`, `role="grid"`, `aria-expanded`) and common component class patterns in `PageUnderstandingService.EXTRACTION_EXPRESSION`.
- **Rationale:** ARIA is the W3C industry standard adopted across React, Vue, Material-UI, Ant Design, and Radix. It guarantees generalizability across the entire public web rather than overfitting single test sites.
- **Alternatives Considered:** Hardcoded website scrapers (rejected due to fragility and lack of generalizability).

### 2. Episodic Trajectory Memory via Local SQLite / RAG Retrieval
- **Decision:** Store completed task trajectories (`domain`, `goal`, `steps`, `axNodes`, `commands`) in `SessionMemoryL2` and retrieve the top-1 matching trajectory when a task starts on a known domain.
- **Rationale:** Enables instant, zero-weight adaptation. When the user repeats a task or similar action on a known domain, the agent receives the exact sequence that previously worked as an in-context demonstration.
- **Alternatives Considered:** On-device gradient updates / LoRA (rejected due to compute overhead, instability, and latency on end-user machines).

### 3. Clean Dataset Export Schema for Offline Training
- **Decision:** Structure stored replay trajectories in an exportable JSON schema containing `(stateSnippet, goal, axTreeContext, actionVector)`.
- **Rationale:** Bridges the gap between local execution and future offline fine-tuning of Laya SLM / Decision Transformers.

## Risks / Trade-offs

- **[Risk]** Floating portal dropdowns mounted on `<body>` might have bounding boxes outside the parent container.
  - *Mitigation:* `PageUnderstandingService` scans top-level portal containers (`[role="listbox"]`, `.ant-select-dropdown`, `.pac-container`) and surfaces them under active interactive elements with high confidence.
- **[Risk]** Sensitive user data (passwords, PII) in recorded trajectories.
  - *Mitigation:* `SessionMemoryL2` and trajectory recording sanitize sensitive values (password fields, masked tokens) before saving replay steps.

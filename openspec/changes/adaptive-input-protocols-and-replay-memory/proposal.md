## Why

Modern web applications (e.g. flight booking, e-commerce, enterprise dashboards) heavily rely on non-native WAI-ARIA complex inputs, such as floating comboboxes/autocompletes (rendered in floating portals attached to document root) and popover calendar datepickers (matrix grids with month steppers and range selection). Currently, autonomous agents struggle with these widgets due to lack of WAI-ARIA semantic understanding and lack of user-adaptive episodic memory. 

By grounding agent interactions in standard WAI-ARIA input protocols (Combobox, Listbox, Calendar Grid) and leveraging local episodic trajectory retrieval (`LayaReplayTracker` / `SessionMemoryL2`), the browser agent can operate reliably across the public web and continuously adapt to user habits without requiring costly continuous neural model retraining.

## What Changes

- **WAI-ARIA Semantic Perception**: Enhance `PageUnderstandingService` and `AccessibilityTreeExtractor` to explicitly identify and contextualize `role="combobox"`, `aria-autocomplete`, `aria-haspopup="listbox"`, and calendar datepicker containers (`role="grid"`, `[aria-roledescription="datepicker"]`, `[class*="calendar" i]`).
- **Atomic Rich Input Protocols**: Expand system prompt instructions and execution runtime to support structured 2-step combobox interaction (`replaceText` query -> select option from active listbox) and formatted date range input.
- **Local Episodic Trajectory Memory (Zero-Weight Adaptation)**: Connect `LayaReplayTracker` and `SessionMemoryL2` to store successful workflow trajectories by domain and goal, and dynamically inject matching domain demonstrations into the agent's prompt context on subsequent sessions.
- **Privacy-Preserving Dataset Export**: Provide an optional export pipeline for anonymized successful trajectory replays to serve as gold-standard training data for future local SLM (Laya) fine-tuning.

## Capabilities

### Modified Capabilities
- `page-understanding`: Enriches extraction of WAI-ARIA comboboxes, active autocomplete suggestions, and calendar datepickers.
- `action-execution`: Implements atomic handling for combobox typing with automatic suggestion confirmation and datepicker inputs.
- `agent-loop-runtime`: Injects domain-specific episodic trajectory demonstrations from previous successful user/agent interactions into the agent execution loop.

## Impact

- `src/ai/page_understanding_service.ts`: Augmented DOM extraction script for WAI-ARIA comboboxes, listboxes, and calendar grids.
- `src/ai/assistant_response.ts`: Enriched system prompt with standard WAI-ARIA input protocols and dynamic injection of retrieved episodic trajectories.
- `src/core/laya_replay.ts` & `src/ai/memory/session_memory_l2.ts`: Trajectory recording and nearest-neighbor domain/goal matching for in-context demonstration retrieval.

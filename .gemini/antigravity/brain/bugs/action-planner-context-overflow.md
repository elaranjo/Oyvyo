# Browser action planning ignored the configured reasoning model

## Root cause

The action loop ignored the configured `models.action` choice. It sent every fresh-page decision to bundled Qwen 2.5 0.5B even when Ollama, Anthropic, or Gemini was selected. The configured external model was only used for an optional macro plan, so it could not correct individual decisions. In addition, the oversized observation produced a 14,969-token prompt against the bundled llama.cpp worker's 8,192-token context, causing inference to fail before the local model could plan an action. A temporary search-specific navigation shortcut bypassed that failure and made one test scenario appear fixed without restoring general planning.

## Fix

Removed the phrase-matching Google navigation shortcut. Rust now builds a bounded prompt under 7,000 UTF-8 bytes, compacts fields and recent history, and prioritizes visible controls by overlap with the task. The configured action model receives this prompt for every fresh-page decision when an external provider is selected. Rust remains responsible for parsing the proposal, validating the target against the current DOM generation, applying safety and permission rules, and authorizing execution. Embedded provider selection continues to use the bundled local model. The model receives general multi-step browsing guidance without task-specific URL construction. Retry prompts obey the same context limit.

The browser cursor issue is separate: page navigation clears injected DOM. `VisualPerceptionLayer` now remembers the last cursor location during a task and recreates the indicator on each fresh observation, clearing that saved location when dismissal is scheduled.

## Prevention

- Route each action decision through the model selected in settings; do not replace model reasoning with task-specific phrase matching.
- Keep planner input bounded below the bundled model's context size, including observations and retries.
- Test prompt construction with oversized page text, fields, histories, and DOM nodes.
- Prefer generic observation compaction and action planning over user-phrase-to-action shortcuts.

## Files

- `crates/oyvyo-agent-sidecar/src/main.rs`
- `crates/oyvyo-core/src/runtime.rs`
- `src/ai/visual_perception.ts`
- `src/tests/visual_perception.test.ts`

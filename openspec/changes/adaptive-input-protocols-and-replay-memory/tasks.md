## 1. WAI-ARIA Semantic Perception & Extractor

- [x] 1.1 Update `EXTRACTION_EXPRESSION` in `src/ai/page_understanding_service.ts` to detect `role="combobox"`, `aria-autocomplete`, `aria-haspopup="listbox"`, `role="listbox"` portal items, and calendar datepicker containers (`role="grid"`, `[aria-roledescription="datepicker"]`, `.calendar`, `.datepicker`).
- [x] 1.2 Add semantic hints (`combobox-input`, `combobox-option`, `datepicker-cell`) to `InteractiveElementSnapshot` and verify with unit test in `src/tests/page_understanding_service.test.ts`.

## 2. Prompt Protocols for Rich Components

- [x] 2.1 Enrich `buildSystemPrompt` in `src/ai/assistant_response.ts` with explicit WAI-ARIA protocols for Combobox (2-phase autocomplete) and Datepicker (direct masked typing or calendar grid cell selection).
- [x] 2.2 Add unit test verifying that combobox and datepicker scenarios in `assistant_response.test.ts` emit the appropriate atomic commands.

## 3. Episodic Trajectory Memory (LayaReplay & SessionMemoryL2)

- [x] 3.1 Implement trajectory recording in `src/ai/memory/session_memory_l2.ts` that saves successful multi-step executions tagged by URL domain and user goal.
- [x] 3.2 Implement domain trajectory retrieval in `src/ai/assistant_response.ts` to inject matching past demonstrations as `[DEMONSTRAÇÃO DE FLUXO BEM-SUCEDIDO NESTE SITE]` into the agent's initial prompt context.
- [x] 3.3 Add unit tests in `src/tests/agent_memory_system.test.ts` and `src/tests/laya_replay.test.ts` verifying recording, retrieval, and prompt injection of domain demonstrations.

## 4. Verification & Validation

- [x] 4.1 Run full typecheck (`npm run typecheck`) and Vitest test suite (`npm test`) to ensure 100% test pass rate with no regressions across all components.

## 1. Visual Observation Model

- [x] 1.1 Add a structured visual observation data model for clean screenshots, visible text regions, affordances, bounding boxes, confidence, and evidence source; verify with unit tests that observations preserve source and confidence fields.
- [x] 1.2 Add provider normalization for vision responses so supported providers produce the same internal observation shape; verify with mocked Anthropic/Gemini/embedded provider responses.
- [x] 1.3 Add an explicit text-only fallback observation path for providers without image analysis; verify fallback marks the absence of visual confidence instead of fabricating visual evidence.

## 2. Clean Screenshot First Pass

- [x] 2.1 Update page analysis to capture a clean screenshot before Set-of-Marks overlays are injected; verify screenshots sent to the vision pass do not include marker containers.
- [x] 2.2 Preserve the existing marker-overlaid screenshot path only for grounding/recovery passes; verify marker screenshots are requested only after the clean visual pass or fallback decision.
- [x] 2.3 Add regression coverage for a visible composer control such as "Start a post"; verify the clean visual observation includes the visible text and approximate region.

## 3. Evidence Fusion

- [x] 3.1 Merge visual observations with DOM, accessibility, and page-understanding snapshots into one decision context; verify visual evidence appears before marker context in the final prompt.
- [x] 3.2 Preserve conflicts between visual and DOM/accessibility evidence instead of overwriting one with the other; verify a test fixture reports conflicting labels with distinct sources.
- [x] 3.3 Enrich actionable candidates with visual text and intent when visual regions overlap current interactive targets; verify "Start a post" maps to a compose-content candidate.

## 4. Action Grounding

- [x] 4.1 Implement visual-to-target grounding by overlap, containment, proximity, accessible name, editability, disabled state, and confidence; verify unit tests cover unique match, no match, and multiple matches.
- [x] 4.2 Allow high-confidence visual targets to resolve to validated coordinates only after hit-testing against the current viewport; verify coordinate actions are rejected when hit-test does not match the candidate.
- [x] 4.3 Keep marker IDs as an explicit grounding output when generated; verify stale marker IDs from previous observations are rejected.

## 5. Runtime Policy

- [x] 5.1 Update the agent loop so each round starts from a vision-first observation and only then decides whether markers are needed; verify runtime events show clean observation before marker generation.
- [x] 5.2 Add adaptive marker policy for ambiguity, low confidence, provider fallback, precise click needs, and failed action recovery; verify tests trigger marker generation in each condition.
- [x] 5.3 Invalidate visual grounding after navigation, relevant scroll, layout mutation, or component state change; verify a post-action round does not reuse stale visual evidence.

## 6. Verification and Regression Coverage

- [x] 6.1 Add a LinkedIn-style fixture with "Start a post" implemented as non-semantic/div-heavy markup; verify the agent selects the composer target without relying on URL changes.
- [x] 6.2 Add an obfuscated-attribute fixture where ids/classes/names change between observations; verify visual text and current grounding still identify the correct target.
- [x] 6.3 Add an ambiguity fixture with two visually similar post/article controls; verify the runtime requests marker grounding before clicking.
- [x] 6.4 Add a failed-click recovery test; verify the next round re-observes, generates grounding, and does not repeat the failed stale action.
- [x] 6.5 Run `npm run typecheck`, targeted unit tests for visual observation/grounding/runtime, and `npm run build`; verify all pass before implementation is considered complete.

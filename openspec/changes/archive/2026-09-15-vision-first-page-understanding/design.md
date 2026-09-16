## Context

See `proposal.md` for motivation. The current agent already has three partial layers: page understanding from DOM/accessibility-style extraction, visual perception with Set-of-Marks, and a runtime loop that asks the model for structured actions. The missing architecture is the ordering and reconciliation of those layers: understanding should start from what is visibly on screen, while markers should ground action only when needed.

The current safety constraint remains: the model must not execute a click based on hallucinated visual text or stale IDs. Visual evidence is allowed to influence target choice only after it is reconciled with current executable targets or validated coordinates.

## Goals / Non-Goals

**Goals:**

- Make clean screenshot analysis the first observation used to understand the visible page.
- Represent visible text, regions, affordances, and likely intent as structured evidence with confidence and source.
- Cross visual detections with DOM/accessibility/actionable targets before execution.
- Use Set-of-Marks adaptively for ambiguity, precise click grounding, fallback, and failure recovery.
- Keep the runtime safe against stale observations, hallucinated IDs, and state changes without URL changes.

**Non-Goals:**

- Do not remove Set-of-Marks.
- Do not make provider-specific vision output directly executable.
- Do not require every provider to support native image input; text-only fallback must remain.
- Do not solve full-page OCR beyond the visible viewport in this change.
- Do not automate sensitive external actions beyond the existing permission model.

## Decisions

1. Use a two-stage visual observation.

   First capture a clean screenshot for understanding. Only after the visual target candidates are known should the system generate markers if the action needs explicit grounding or recovery. This avoids marker overlays hiding the very text the vision model needs to read.

   Alternative considered: always send marker-overlaid screenshots first. Rejected because it makes markers the comprehension layer and can obscure UI text on dense pages.

2. Introduce structured visual evidence, not free-form visual authority.

   Vision output should become structured observations: visible text, bounding boxes, region roles, candidate affordances, confidence, and source. Free-form descriptions may help debugging but must not be the source of executable IDs.

   Alternative considered: re-enable free-form visual descriptions in the controller prompt. Rejected because previous failures showed that models can invent or confuse marker IDs.

3. Ground actions through current executable targets.

   A visual candidate becomes actionable only after matching a current target by overlap, containment, proximity, accessible name, DOM state, or validated coordinate hit-test. Marker IDs remain acceptable, but they are one grounding method rather than the main understanding method.

   Alternative considered: click directly on visual bounding-box centers. Rejected as the default because it can hit overlays, nested controls, disabled controls, or stale layout after mutation.

4. Keep DOM/accessibility as corroborating evidence.

   DOM and accessibility remain essential for editability, disabled state, labels, values, expanded state, and verification. They should no longer override clear visible evidence unless the conflict is explicit and confidence is low.

   Alternative considered: vision-only agent loop. Rejected because visual-only understanding cannot reliably know hidden state, text input value, disabled status, or action confirmation.

5. Add adaptive marker policy to the runtime.

   The runtime should request or emphasize markers when confidence is low, several candidates match, a click fails, coordinates cannot be validated, or the active provider lacks vision support.

   Alternative considered: always avoid markers unless failure occurs. Rejected because some pages require precise target selection even when the visible intent is clear.

## Risks / Trade-offs

- Visual model misses text or misreads UI → Combine with DOM/accessibility and preserve confidence/source rather than treating vision as fact.
- Extra screenshot pass increases latency → Cache observation per round and only generate markers when needed.
- Bounding boxes drift after page mutation → Invalidate visual grounding after scroll, navigation, layout mutation, or state changes.
- Provider differences in vision output → Normalize provider responses into an internal visual observation schema and keep text-only fallback.
- Coordinate clicks can be unsafe on dense UI → Prefer marker or hit-tested target unless coordinate confidence is high.

## Migration Plan

1. Add the visual observation schema and normalize clean screenshot analysis into it.
2. Update page context assembly to present visual understanding before marker context.
3. Add visual-to-target reconciliation and confidence scoring.
4. Update runtime marker policy to generate markers adaptively.
5. Add regression tests for LinkedIn-style "Start a post", div-heavy controls, obfuscated attributes, ambiguous candidates, and failed action recovery.
6. Keep the existing marker-first flow behind fallback paths until the vision-first flow is verified.

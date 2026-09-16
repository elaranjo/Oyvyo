## Why

The browser agent currently treats Set-of-Marks and DOM-derived metadata as the primary way to understand a page. This makes the agent brittle on modern pages where the visible screen clearly communicates intent, but the DOM is sparse, noisy, non-semantic, virtualized, or intentionally obfuscated.

We need the agent to first understand what the user can see on screen, then use markers and DOM evidence to ground safe actions. This avoids failures such as missing an obvious "Start a post" control while still preventing hallucinated click targets.

## What Changes

- Introduce a vision-first observation pipeline that analyzes a clean screenshot before marker overlays are added.
- Treat visual understanding as the primary evidence for page layout, visible text, affordances, regions, and user-facing intent.
- Reposition Set-of-Marks as an action grounding and recovery mechanism rather than the primary comprehension layer.
- Add visual-to-action grounding that maps vision-detected text/regions/bounding boxes to executable targets, marker IDs, or safe coordinates.
- Keep DOM, accessibility tree, and page-understanding extraction as corroborating evidence, especially for hidden state, editability, labels, and verification.
- Use markers when the visual target is ambiguous, when coordinate grounding confidence is insufficient, or when an action fails and requires re-grounding.
- Preserve safety: the model must not execute actions from hallucinated visual descriptions without grounding against the current observation.

## Capabilities

### New Capabilities

- _None_: this change modifies the behavior of existing page understanding, grounding, and runtime capabilities.

### Modified Capabilities

- `page-understanding`: make visual observation the first evidence source for visible content, layout, regions, and affordances, with DOM/accessibility as corroborating evidence.
- `visual-grounding-expansion`: extend visual grounding from marker injection to clean-screenshot visual understanding and visual text/region grounding.
- `ephemeral-element-grounding`: require vision-derived targets to be grounded to the current observation before execution, using marker IDs or validated coordinates.
- `agent-loop-runtime`: update the observe/decide/act loop so each decision receives a vision-first observation and only requests markers when needed for action grounding, ambiguity resolution, or recovery.

## Impact

- Affected code areas:
  - visual perception and screenshot capture
  - page understanding snapshots
  - agent context construction
  - action grounding and verification
  - agent loop continuation/retry logic
  - tests for LinkedIn-style composer controls, div-heavy pages, obfuscated attributes, and failed grounding recovery
- Provider impact:
  - vision-capable providers should receive clean screenshots as first-class evidence
  - text-only providers require a deterministic fallback using DOM/accessibility and current Set-of-Marks
- No breaking user-facing API changes are expected.

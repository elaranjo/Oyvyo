## Context

The browser owns component implementations, interaction authority and media handles. Earlier comparison surfaces have persisted layouts with localized tab keys.

## Goals / Non-Goals

Enable the agent to choose the arrangement, labels and content inside chat. External effects continue through the existing browser runtime.

## Decisions

Validate a rooted component tree and bind actions to the owning turn. Derive tab navigation from the actual children. Keep readable text when optional presentation fails. Resolve media by host-issued identity and preserve profile boundaries.

## Risks / Trade-offs

Invalid model output falls back to text or a source list. Older saved layouts require compatibility with their localized labels.

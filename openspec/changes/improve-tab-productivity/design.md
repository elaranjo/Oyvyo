## Context

See `proposal.md` for motivation. `src/main/tabs.ts` currently owns one global `Map` of live `BrowserTab` objects, and the renderer receives a flat projection with URL, title, favicon, and loading. Reordering rebuilds that map; recently closed tabs retain only URL/title. There is no explicit window ownership, pin/group metadata, audio state, or transactional batch operation. Session persistence is expected from `add-browser-history-session-recovery` and must not be duplicated here.

Advanced operations touch live `BrowserView` ownership, ordering, multiple UI projections, audio events, session serialization, agent target synchronization, profile-owned windows, and future multi-window behavior. This change is the sole owner of basic per-tab audibility/mute and publishes a `MediaState` contract consumed by `add-reading-translation-media-tools`, which owns only advanced session/PiP controls. The model therefore needs a stable separation between runtime-only objects and serializable metadata.

## Goals / Non-Goals

**Goals:**

- Introduce window-scoped ordered tab collections with stable IDs and serializable productivity metadata.
- Make pinning, grouping, batch close, duplication, moving, search, and mute atomic domain operations.
- Preserve agent/browser-manager consistency after any operation.
- Restore persistent organization through the session-recovery store without persisting false runtime activity.
- Keep large tab sets reachable and the active tab visible with accessible controls.
- Publish one revisioned `MediaState` authority for basic audible/muted fields and document generation.

**Non-Goals:**

- Synchronize groups or tabs across devices.
- Suspend/discard background tabs or implement memory-based tab sleeping.
- Share a single live `webContents` between windows or let downstream media features redefine audible/muted ownership.
- Introduce cloud workspaces or collaborative tab groups.

## Decisions

### 1. Split live tab runtime from serializable tab metadata

Each stable tab ID will index a runtime record (`BrowserView`, popup handles, agent messages) and a serializable record (window ID, URL/title/favicon projection, loading, pinned, muted, group ID, order, and restoration data). Audio-producing is runtime-only. A single projector composes renderer snapshots so new fields cannot diverge between list and incremental events.

Alternative considered: keep adding fields directly to the existing object and serialize it selectively. Mixing Electron objects and persistent data makes cloning, migration, and testing fragile.

### 2. Replace the global order map with window-scoped collections

A tab registry will maintain stable lookup by tab ID and an ordered collection per browser window. Each collection tracks active tab ID, pinned boundary, group ordering, and last-active information. Moving between windows transfers metadata and re-parents or recreates the view according to Electron constraints while keeping one logical tab identity and one final owner.

The initial single-window UI uses the same collection model, so adding another window does not require another state format.

Alternative considered: keep one global order and attach optional window IDs. Batch operations such as close-right and group collapse require window-local order; global ordering creates ambiguous semantics.

### 3. Execute advanced operations as validated transactions

Commands compute a complete proposed collection state, validate invariants, then commit metadata and runtime changes in a controlled sequence. Invariants include unique ownership, pinned tabs preceding normal tabs, group membership restricted to one window, a valid active tab, and no duplicated order entries. A failure before commit leaves published state unchanged; runtime failures during transfer trigger compensation or a fresh authoritative snapshot.

Alternative considered: expose primitive renderer calls for each field update. Multi-tab operations could publish intermediate invalid states and leave agent targeting stale.

### 4. Define pinned and group ordering explicitly

Each window has a pinned sequence followed by an ordered sequence of group headers and ungrouped tabs. A group record owns name, color token, collapsed state, and ordered member IDs. Dragging across the pinned boundary explicitly toggles pin state; pinned tabs cannot belong to ordinary groups in this increment. Group collapse is renderer presentation state persisted with the group, not tab destruction.

Alternative considered: encode group and pin position in a single numeric sort key. Insertions and cross-boundary moves become difficult to validate and migrate.

### 5. Own and publish basic `MediaState` from the tab domain

The tab domain listens for native audio-state changes and owns `{tabId, documentGeneration, revision, audible, muted}` as the basic `MediaState`. The mute command updates the actual `webContents` audio mute state and persistent `muted` metadata; audible remains transient. Navigation increments document generation, every accepted change increments revision, and stale events are rejected. Restored tabs reapply mute but begin `audible: false` until Electron reports playback.

`add-reading-translation-media-tools` subscribes to this contract and may publish a separate extension keyed by tab/generation for active media session, playback controls, metadata and PiP. It consumes rather than shadows basic audible/muted, and all mute commands route back to the tab-domain command.

Alternative considered: let media-tools own another full `MediaState` or infer audio from DOM. Two authorities race on navigation/restore, while DOM inference fails across origins; both are rejected.

### 6. Build tab search from a global read-only index

A lightweight index projects open tabs across windows using tab ID, window, group, title, URL, last-active time, pinned state, and audible state. Query matching and stable ranking occur in the main process; the renderer receives bounded results and invokes activate/close commands by ID. Index updates derive from authoritative collection revisions.

Alternative considered: concatenate renderer-local tab lists. Hidden windows may not have an active renderer, and results could be stale or incomplete.

### 7. Use scrolling plus a searchable overflow, not unlimited shrinking

The tab strip will reserve minimum hit-target widths, keep pinned tabs compact, and scroll the normal region. Activating a tab scrolls it into view. A keyboard-accessible overflow/search control exposes all tabs and group context. Group headers remain in the same navigation order as their members.

Alternative considered: continuously shrink tabs to fit. At realistic counts titles and close/mute targets become unusable.

### 8. Extend the existing session format through its owner

This change contributes a versioned productivity section to the session-recovery schema: window/collection order, pinned, muted, groups, collapse, and last-active hints. A migration supplies unpinned, unmuted, ungrouped defaults for earlier records. It does not create another persistence file. Runtime-only audible/loading state is excluded.

Alternative considered: introduce a tab-productivity store separate from session recovery. Two stores could restore incompatible orders or duplicate tabs.

### 9. Resynchronize browser-manager ownership after commits

Any transaction that changes active tab, window ownership, or destroys a view ends by selecting a deterministic surviving active tab and notifying the existing browser/agent manager before publishing completion. Operations incompatible with an active agent run are disabled or rejected by the same main-process guard used for basic tab actions.

Alternative considered: let UI updates indirectly trigger agent resynchronization. Background and keyboard operations do not guarantee such a UI path.

## Risks / Trade-offs

- [Window-scoped refactor touches the core tab runtime] → Introduce projections and invariants first, preserve basic IPC compatibility, and cut over operations incrementally.
- [Moving live views between windows can fail on platform/Electron constraints] → Encapsulate transfer, validate destination first, and fall back to recreation with explicit state limitations rather than duplicate ownership.
- [Batch close may interact with beforeunload dialogs] → Model each close result, stop or report partial user-cancelled outcomes, and publish only the actual authoritative survivors.
- [Large indexes and snapshots can increase UI churn] → Publish collection revisions, bounded search results, and incremental runtime fields such as audio.
- [Group persistence can conflict with older session data] → Keep migration additive and let the session owner perform one schema upgrade.
- [Advanced media consumers regress basic state with stale events] → Version by tab/document generation, expose read-only subscription, and require mute commands to return through the tab owner.

## Migration Plan

1. Introduce serializable metadata and a single projector while retaining the existing one-window collection behavior.
2. Add window-scoped registries and migrate current tabs into the primary window collection at startup.
3. Extend session recovery with productivity metadata and backward-compatible defaults.
4. Add transactional pin/mute/duplicate/close/move commands, audio observation, and the revisioned basic `MediaState` contract.
5. Add groups, search index, overflow, and accessible renderer interactions.
6. Enable cross-window movement only after window-scoped invariants and restore tests pass.
7. Remove direct map-rebuild ordering paths once all callers use collection transactions.

Rollback can disable advanced commands and render the same collections as a flat tab list. Session readers must ignore unknown productivity fields; rollback must preserve URLs and basic order even if group presentation is unavailable.

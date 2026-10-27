## Context

See `proposal.md` for motivation. `BookmarkManager` currently stores a flat list in renderer `localStorage`; `BookmarkBar` reads it only on mount and does not share an evented source of truth. Import writes through that renderer helper, while folders are represented as an optional string rather than a hierarchy. New tabs default to an external Google URL.

This change needs durable main-process ownership, a migration path from renderer storage, a structured tree that can preserve import/export ordering, live updates across chrome surfaces, and a trusted internal new-tab document. It runs on the profile foundation: every store, IPC request, import/export and internal page is bound to the immutable `ProfileContext` derived from its owning window. It depends on the omnibox change for confirmed-URL/star/search contracts and on `internal-page-registry` for internal routing; history/session recovery remains optional for recent destinations.

## Goals / Non-Goals

**Goals:**

- Create one versioned bookmark tree and mutation boundary in the main process.
- Migrate legacy data idempotently and report partial import/migration outcomes.
- Keep star, manager, bar, import, export, and new-tab shortcuts synchronized through snapshots/events.
- Serve a network-independent, least-privilege internal new-tab page.
- Preserve compatibility when history or omnibox upgrades are not yet available.
- Prove isolation with two simultaneous profile contexts for stores, events, import/export, and new-tab preferences.

**Non-Goals:**

- Synchronize bookmarks or new-tab preferences across devices.
- Fetch remote thumbnails, sponsored shortcuts, recommendations, or remote search suggestions.
- Implement a full extension-compatible bookmarks API.
- Merge browsing-history persistence into the bookmark store or create a second profile/settings/internal-page registry.

## Decisions

### 1. Store a normalized, versioned bookmark tree per `ProfileContext`

The profile store factory supplies a durable document for the trusted `ProfileContext`; its document contains a schema version, root IDs, and an ID-indexed collection of folder and bookmark nodes. Folders own ordered child ID lists; bookmark nodes contain title, canonical URL, dates, and optional favicon reference. Stable opaque IDs allow reorder and move operations without rewriting descendant paths. Visible profile names and renderer-provided IDs are never used to derive paths.

Writes will validate the complete proposed mutation, update memory, persist atomically using a temporary file plus replace, then publish a new collection revision. The renderer receives serializable projections, never a writable backing object.

Alternative considered: retain a flat array with slash-delimited folder names. That cannot safely represent renames, nested ordering, or folders whose names contain delimiters.

### 2. Derive profile from IPC sender and publish revisioned events

Preload will expose bounded operations for snapshot, lookup-by-URL, create/update/remove/move/reorder, import/export, and preference changes. The handler resolves the sender's window/tab registration to `ProfileContext` and rejects unregistered or mismatched senders; profile IDs are not accepted as authority in payloads. Every successful mutation returns the resulting per-profile revision; subscribers receive only events for their context and refresh when their revision is older. Mutations include the caller's base revision so conflicts can be rejected and retried rather than silently overwriting newer edits.

Alternative considered: broadcast entire collections after every mutation. It is simple but scales poorly and encourages renderer state to become another source of truth. Revisioned invalidation keeps correctness while allowing optimized projections later.

### 3. Migrate renderer `localStorage` through a profile-bound one-time handshake

Because main-process code cannot directly read the renderer's legacy storage, the chrome renderer for the migration owner window will read the known legacy keys, validate them into a migration payload, and call a migration command only when the initial profile store reports `legacyMigration: pending`. The main process derives that `ProfileContext` from the sender, deduplicates, atomically persists accepted records and the completion marker, then asks the renderer to remove legacy keys only after success. Other profiles never ingest the global legacy payload.

Malformed records are counted and excluded. Repeating the handshake after a crash returns the previously committed result and cannot duplicate records.

Alternative considered: mark migration complete before persisting. That risks irreversible data loss on crash and is rejected.

### 4. Define canonical URL equivalence once

Bookmark star lookup, migration, browser import, file import, and deduplication will share one canonicalization policy. It will normalize safe host/scheme casing and default ports while preserving path, query, and fragment semantics unless the import format explicitly lacks them. The original navigable URL remains stored for display/navigation.

Alternative considered: deduplicate using the raw URL string or by origin alone. Raw comparison creates obvious duplicates; origin-only comparison incorrectly collapses distinct pages.

### 5. Build all bookmark surfaces on the same domain commands

The omnibox star opens an editor over lookup-by-current-committed-URL. The manager operates on the full tree; the bar requests a projection of its designated folder; the new-tab page requests pinned shortcuts separately from bookmark hierarchy. Drag-and-drop computes a domain move/reorder command and waits for confirmation before finalizing visual order.

Alternative considered: let each surface mutate cached arrays and reconcile later. That reproduces the current stale-bar behavior and complicates conflict handling.

### 6. Register the new-tab page through `internal-page-registry`

The shared `internal-page-registry` owns scheme registration, URL resolution, CSP baseline, profile-aware partition selection and route uniqueness. This change contributes the fixed new-tab descriptor, bundled assets and dedicated preload capabilities for search, shortcut, preference and navigation commands. The registry derives `ProfileContext` from the owning tab; the document cannot select another profile, access Node, or claim a web origin. The tab projection supplies a localized internal title and origin kind.

Alternative considered: create another scheme router, use a public search URL, or use a `file://` document. A second router splits security policy, a public URL fails offline and leaks startup behavior, and `file://` provides poor origin semantics.

### 7. Keep pinned shortcuts and new-tab preferences separate from bookmarks

The new-tab store will persist ordered shortcut records and section visibility with its own schema version. A shortcut may reference a bookmark ID but also supports an independent title/URL snapshot so deleting a bookmark does not unexpectedly destroy the user's start page. Recent items are read-only projections from history and are omitted when history is unavailable or disabled.

Alternative considered: use the bookmark bar folder as the only shortcut source. This couples two distinct layouts and prevents users from curating them independently.

### 8. Import/export is staged and report-driven

Importers produce a validated intermediate tree and diagnostics before a single store transaction merges it. Export takes a consistent store revision and writes a standard bookmarks HTML representation to a user-chosen path. Cancellation is a neutral result. Imports from browser profiles and files share the same merge/dedup pipeline.

Alternative considered: call `add` once per imported item. Partial persistence and repeated broadcasts would make cancellation, failure reporting, and hierarchy preservation unreliable.

## Risks / Trade-offs

- [Legacy migration depends on the old renderer profile being available] → Run the handshake before removing old chrome code and retain source keys until atomic success is acknowledged.
- [Large trees can make full manager snapshots expensive] → Keep normalized storage, revisioned queries, and bounded bar/new-tab projections; add pagination to search if measurements require it.
- [Concurrent edits can reorder against stale state] → Require base revisions for structural mutations and refresh/retry explicitly on conflict.
- [Favicons or thumbnails can leak network activity] → Reuse locally observed favicon references only; do not fetch remote artwork from the manager or new-tab page.
- [Internal scheme expands trusted surface] → Route only fixed resources, enforce CSP, and expose a separate least-privilege preload.
- [IPC/store requests cross profile boundaries] → Derive `ProfileContext` from registered senders and run reproducible two-profile isolation tests for queries, mutations, events and exports.

## Migration Plan

1. Land `ProfileContext`, omnibox contracts and `internal-page-registry`; introduce profile-scoped main-process stores and read/query IPC with no UI cutover.
2. Enable the idempotent legacy handshake and verify counts before removing legacy keys.
3. Move import and bookmark surfaces to domain commands and revisioned events.
4. Register the internal scheme and enable the new-tab destination for fresh tab creation.
5. Add new-tab shortcuts/preferences and optional history projections.
6. Remove production test favorites and the writable `BookmarkManager` localStorage path.

Rollback can switch new-tab creation back to the previous external destination and render bookmark surfaces read-only from the new store. The migrated store remains authoritative; rollback must not recreate legacy writes or delete migrated data.

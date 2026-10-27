## Context

See `proposal.md` for motivation. The browser already owns `BrowserView` instances and a preload bridge, but common page tools are absent. Shortcut handling is split between browser chrome and web-content input events, and there is no common command boundary for actions that must resolve the active tab, open native dialogs, or survive a tab changing while the user confirms an operation.

These tools cross renderer chrome, `webContents`, native dialogs, clipboard/share integration, filesystem selection, permissions, the tab lifecycle, and profile-owned content preferences. Every persistent zoom lookup receives the immutable `ProfileContext` derived from the owning window/tab. They must not expand untrusted page privileges or allow page-provided context-menu data to become unchecked navigation or filesystem input.

## Goals / Non-Goals

**Goals:**

- Provide a common command service for find, zoom, print/PDF, context actions, save, copy, and share.
- Resolve and validate tab targets at execution and confirmation boundaries.
- Make shortcut behavior identical whether focus is in browser chrome or page content.
- Keep platform-specific capabilities explicit and degrade safely when unavailable.
- Surface progress, cancellation, and errors without blocking the browser runtime.

**Non-Goals:**

- Add translation, reader mode, password/autofill management, or picture-in-picture.
- Replace the operating system print UI, share sheet, or file picker.
- Build a general download manager; saved-page output uses a narrow operation owned here.
- Expose arbitrary `webContents` methods to the renderer.

## Decisions

### 1. Route tools through a typed main-process command service

Each command will accept a narrow payload and resolve a stable tab ID to live `webContents` immediately before acting. Long-lived operations receive an operation ID and captured tab identity; after native confirmation they validate whether the source still exists and whether the action is allowed to continue. Results use a common success/cancelled/error envelope.

The preload exposes individual typed methods and event subscriptions rather than a generic invoke channel.

Alternative considered: call Electron APIs directly from component-specific IPC handlers. That duplicates lifecycle checks and makes behavior inconsistent across toolbar, menus, and shortcuts.

### 2. Keep find sessions scoped to one tab and chrome window

The renderer owns query UI state; the main command service owns the active `findInPage` request and listens for result updates. Every new query or direction change supersedes the previous request. Closing the UI, switching tabs, navigating the source document, or destroying the tab calls stop-find and clears highlights. Result events include operation and tab IDs so stale matches are ignored.

Alternative considered: persist a query per tab. The first increment favors predictable cleanup and avoids stale highlights; per-tab remembered queries can be added later without changing the command contract.

### 3. Persist zoom override by `ProfileContext` and canonical origin

Zoom commands operate on the active tab but derive its trusted `ProfileContext` and read/write a bounded override for the canonical web origin through the profile settings service. Resolution follows the foundation's layers: origin override, profile default, application/platform default. `Ctrl/Cmd+0` deletes the origin override and reapplies the resulting effective profile default; it never writes a hard-coded 100%. Internal documents and error pages cannot poison web-origin preferences. New documents apply the effective value after commit. Limits and step values come from the profile/default-settings contract shared by menus and keyboard commands.

Alternative considered: persist zoom only by tab or reset to a local 100% constant. Tab-only zoom is lost on new navigation, while a constant ignores the user's profile default and causes cross-surface disagreement.

### 4. Treat printing and PDF as asynchronous operations

Printing uses the system print flow and maps completion, cancellation, and failure into the common result envelope. PDF export first obtains a user-selected path, captures from the validated source tab, writes atomically, and reports the final path only after the write completes. Only paths returned by the trusted native picker are accepted.

Alternative considered: allow the renderer to submit arbitrary output paths. That broadens filesystem authority and creates validation inconsistencies.

### 5. Build context menus exclusively in the main process

The main process listens to context-menu events and derives menu items from Electron's trusted context parameters plus current edit/navigation capability. Page-provided labels are never executable commands. Link/image/media URLs are parsed and checked against the navigation/security policy before being copied, opened, or saved. Opening in a background tab passes an explicit activation flag into tab creation.

Alternative considered: send context data to React and render an HTML menu. Native menus better match platform editing behavior and keep privileged actions away from page-adjacent DOM.

### 6. Separate saved-page, clipboard, and share adapters

Copy URL uses only the active tab's committed navigation snapshot. Saved page uses Electron's supported save capability behind a native path selection and reports format limitations. Sharing is an optional platform adapter discovered at runtime; absence disables the action rather than falling back to shell commands. Selection/text sharing payloads are length-bounded and sanitized.

Alternative considered: implement unsupported share behavior through external command invocation. It is less portable and expands injection risk.

### 7. Register reserved shortcuts once and dispatch named commands

A central shortcut map will describe platform chord, command, enablement, and whether it is reserved from web content. Browser chrome handlers and `before-input-event` both call the same dispatcher, with the originating event marked handled. Menu accelerators use the same command identifiers.

Alternative considered: retain component key handlers and add new content handlers. The same chord can then execute twice or diverge by focus location.

### 8. Integrate agent-control locking at command enablement

Commands declare whether they are safe while the browser is controlled by an agent. Mutating or modal commands that could invalidate agent assumptions are rejected consistently before opening UI; harmless copy/read actions can remain available. The command service, not only disabled buttons, enforces this boundary.

Alternative considered: rely solely on renderer `isLocked`. Context menus and content-focused shortcuts bypass that renderer state.

## Risks / Trade-offs

- [Native API behavior differs by OS] → Normalize result envelopes, isolate platform adapters, and test capability absence explicitly.
- [PDF or saved-page work can outlive its tab] → Capture IDs, revalidate before capture/write, and return a clear source-unavailable result.
- [Site zoom persistence can surprise on multi-origin apps] → Key only by committed canonical origin and provide a visible reset command.
- [Origin overrides leak between profiles] → Obtain the store only from trusted `ProfileContext` and cover same-origin/two-profile behavior in integration tests.
- [Context menus expose attacker-controlled URLs] → Parse schemes centrally, cap copied/shared payloads, and never interpolate page strings into executable shell commands.
- [Shortcut reservation can conflict with web applications] → Reserve only standard browser chords and document the command map in tests.

## Migration Plan

1. Add the command/result types and dispatcher with current tab lookup and lock enforcement.
2. Move existing navigation shortcut registration onto the dispatcher before adding new chords.
3. Add find and profile-scoped zoom overrides, including lifecycle cleanup and fallback to the effective profile default.
4. Add native context menus and clipboard actions.
5. Add print/PDF, save-page, and optional share adapters with operation feedback.
6. Remove duplicate component-specific shortcut paths once command parity is verified.

Each tool is feature-gated independently, so rollback can disable its menu/toolbar registration while leaving the shared dispatcher in place. Persisted zoom data is additive and safe to ignore on rollback.

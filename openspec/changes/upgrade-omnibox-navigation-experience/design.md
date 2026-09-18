## Context

See `proposal.md` for motivation. Today `NativeBrowserView` owns a single `url` string that is both the committed address and the user's draft, performs URL/search classification in the renderer, and updates controls from several loosely related tab events. `src/main/tabs.ts` already observes navigation and loading events but publishes only a partial tab projection. Search engine settings, local-history suggestions, TLS state, and first-class main-frame errors are not represented by a common contract.

This change crosses renderer state, main-process tab state, IPC/preload, settings, history/bookmark stores, internal error pages, and shortcut handling. It is implemented after the profile/default-settings foundation and receives an immutable `ProfileContext` from the owning window. It must remain useful when history is unavailable, consume search/home preferences from `browser-default-settings`, consume internal routing from `internal-page-registry`, and consume security truth from hardening rather than infer it from URL text.

## Goals / Non-Goals

**Goals:**

- Establish one authoritative navigation snapshot per tab and a separate renderer-only edit session for the omnibox.
- Make input resolution, suggestion ranking, and search-engine validation deterministic and testable.
- Route navigation commands through one main-process boundary so toolbar and shortcuts cannot execute twice.
- Represent committed, loading, failed, internal, and TLS-invalid navigation states without ambiguous UI.
- Allow suggestion sources to become available independently, with graceful degradation.
- Preserve profile isolation by deriving every settings/store query from the trusted window or IPC sender context.

**Non-Goals:**

- Implement cloud/autocomplete-provider suggestions or send unconfirmed keystrokes to a search service.
- Replace the profile, default-settings, history, bookmark, internal-page-registry, or security stores owned by their respective changes.
- Add general command-palette semantics to the omnibox.
- Bypass certificate interstitials or weaken the security-hardening policy.

## Decisions

### 1. Publish a single versioned navigation snapshot per tab

The main process will derive an immutable snapshot from `webContents` events with at least: committed URL, pending URL when known, `canGoBack`, `canGoForward`, loading, document status, main-frame error category, origin kind, and security state. Tab-list snapshots and incremental events will carry the same shape and a monotonically increasing revision so the renderer can reject stale updates.

The snapshot will update from main-frame navigation start/commit/finish/failure, in-page navigation, loading, history capability, and security events. Subframe failures will not replace the document status. This consolidates the current URL, loading, and title event paths without making title/favicon changes look like navigation commits.

Alternative considered: let the renderer query `getURL`, `canGoBack`, and loading independently after every event. That permits torn state and races during redirects or rapid tab switches, so it is rejected.

### 2. Model omnibox editing as a renderer state machine

The omnibox will maintain `{idle, editing, submitting}` separately from the committed navigation snapshot. Enter moves an edit to submitting; Escape cancels it; a matching commit resolves it; tab changes or unrelated external main-frame navigation terminate it. Metadata-only updates never overwrite the draft.

Selection and popup state will be explicit, including active suggestion ID and keyboard ownership. ARIA combobox/listbox semantics will follow that state rather than being inferred from DOM focus.

Alternative considered: keep the draft in shared tab state. Drafts are ephemeral UI state, can contain sensitive unconfirmed text, and would complicate multi-window synchronization, so they remain renderer-local.

### 3. Consume profile-owned search settings through a pure input resolver

A deterministic resolver will classify trimmed input into supported absolute URL, host-like HTTPS candidate, search query, or blocked scheme. `browser-default-settings` remains the only owner of the versioned search-engine schema and persistence. The omnibox asks that service for the effective preference using the trusted `ProfileContext`, consumes its validated record, and defensively checks the HTTPS URL template and single encoded-query placeholder immediately before navigation. It never writes or migrates search settings itself.

Alternative considered: retain a dot/space heuristic directly in the component. It is difficult to test consistently, mishandles localhost/IP/Unicode cases, and couples UI rendering to navigation policy.

### 4. Aggregate profile-scoped local suggestions behind a bounded IPC query

The renderer will issue a debounced query with a sequence ID. A main-process suggestion service derives `ProfileContext` from the sender, queries only that profile's open tabs, bookmarks, and history concurrently, normalizes URLs for deduplication, caps results per source, and returns typed candidates. Ranking will use a stable tuple based on exact/prefix/token match, source priority, recency/frequency where available, and a deterministic final key. An explicit search action is appended rather than calling remote suggestion APIs.

Late responses with an older sequence ID will be discarded. Source failures are isolated and included only as diagnostic metadata; they do not fail the whole list.

Alternative considered: expose whole history and bookmark collections to the renderer and rank there. That increases data exposure and transfer cost and creates multiple ranking implementations.

### 5. Centralize browser commands and reserved shortcuts

Back, forward, reload/stop, home, focus-location, and navigation submission will be named commands resolved against the active tab at execution time. `before-input-event` on browser content will intercept reserved shortcuts; the browser chrome will call the same command API and mark handled renderer events. No shortcut path will simulate DOM clicks.

Alternative considered: keep parallel shortcut handlers in the renderer and each `webContents`. The current pattern makes duplicate execution and behavioral drift likely.

### 6. Register navigation errors through `internal-page-registry`

Main-frame failures will set the snapshot error state and request the shared `internal-page-registry` to resolve the registered error-page descriptor with an opaque error token and the current `ProfileContext`. Retry resolves the original attempted destination from profile-scoped main-process state; the document receives only the registry-approved preload capability. TLS failures continue through the certificate policy/interstitial supplied by security hardening, while the snapshot reports the invalid state.

Alternative considered: create an omnibox-specific protocol/router or render errors only as chrome overlays. A second router would split origin policy, while an overlay would be unavailable outside the current chrome layout; the shared registry provides one auditable isolation boundary.

### 7. Treat origin identity as structured data

The main process will classify origin kind (`secure-web`, `insecure-web`, `internal`, `file`, `error`, or blocked) and attach certificate status supplied by the security layer. The renderer maps this structure to localized labels and icons; it will never infer trust from an `https:` prefix alone.

Alternative considered: compute a lock icon from the displayed string. This cannot represent certificate errors, internal pages, or mixed navigation states safely.

## Risks / Trade-offs

- [History and security dependencies may land later] → Keep those suggestion/security fields optional and render explicit degraded states; do not create temporary duplicate stores.
- [High-frequency navigation events may cause chrome churn] → Coalesce equivalent snapshots and publish revisions only when observable fields change.
- [Ranking may feel surprising across languages] → Keep the scoring tuple deterministic, test representative Unicode inputs, and expose source labels rather than hiding ranking behavior.
- [Internal error pages can become a privilege boundary] → Use bundled content, opaque tokens, strict CSP, no Node integration, and narrowly scoped retry IPC.
- [A sender could request another profile's settings or suggestions] → Never accept profile IDs from renderer payloads; derive `ProfileContext` from the registered window/tab owner and test two-profile isolation.
- [Shortcut interception can break site behavior] → Reserve only established browser shortcuts and leave unrecognized combinations to page content.

## Migration Plan

1. Land `ProfileContext`, `browser-default-settings`, and `internal-page-registry` contracts, then add the navigation snapshot and command APIs while continuing to populate legacy tab fields from the same source.
2. Move `NativeBrowserView` to snapshot consumption and the explicit edit state machine.
3. Consume effective search settings and enable profile-scoped local suggestion aggregation source by source.
4. Switch navigation failure handling to trusted internal error documents.
5. Remove legacy URL polling and duplicate renderer/content shortcut handlers after parity tests pass.

Rollback can return the chrome to legacy fields and disable suggestions/internal error routing while retaining the additive snapshot schema. Search settings must preserve the last valid built-in default throughout migration.

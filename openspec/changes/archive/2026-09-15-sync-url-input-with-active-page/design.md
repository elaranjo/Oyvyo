## Context

`NativeBrowserView` owns a local `url` state initialized to the default search page. The main process already tracks each tab's URL and emits `tab-updated` for `did-navigate` and `did-navigate-in-page`, but the renderer currently uses those events only to update tab metadata. See `proposal.md` for the user impact.

## Goals / Non-Goals

**Goals:**

- Establish one renderer synchronization path from active-tab state to the URL input.
- Ensure navigation events and tab-selection events update the input with the URL belonging to the active tab.
- Preserve in-progress user input until a navigation or tab-state event commits a new URL.
- Add deterministic tests around event handling and selected-tab behavior.

**Non-Goals:**

- Changing URL normalization, search behavior, or navigation permissions.
- Adding a second browser URL API or changing the BrowserView layout.
- Redesigning tab titles or tab persistence.

## Decisions

1. **Use the existing tab events as the synchronization source.** The main process already receives Electron navigation events and maintains `BrowserTab.url`; forwarding a new event is unnecessary. The renderer will update `url` when `tabs-list` changes the active tab and when `tab-updated` reports the active tab's URL. This keeps the address bar aligned with the same state used by the tab strip.

   **Alternative considered:** polling `getURL()` on an interval. This would add timing races, unnecessary work, and could still briefly show stale data.

2. **Gate `tab-updated` URL writes by the active tab identity.** Updates for background tabs must refresh tab metadata without replacing the address bar for the visible page. The callback will use the current active-tab state, avoiding stale closure behavior from the one-time effect registration.

3. **Treat committed navigation events as authoritative.** After the renderer submits normalized navigation, the input may remain at the submitted text briefly; the subsequent main-process event replaces it with the URL actually committed by Electron, including redirects and canonicalization. Back/forward handlers retain their existing calls, with event-driven synchronization providing the final authoritative value.

4. **Test the observable state transitions at the UI boundary.** Extend the component test harness (or introduce the repository's established UI test approach if one exists) to emit `tabs-list` and `tab-updated` events, assert active-tab filtering, and verify that typing is preserved absent a navigation event. Main-process event payloads should be covered only where needed to prove the URL source is populated.

## Risks / Trade-offs

- [Risk] A `tabs-list` event may arrive before the BrowserView has committed its first URL. → Use the tab payload as the source of truth and retain the existing initial/default behavior until a valid tab state is received.
- [Risk] A background-tab navigation could overwrite the visible URL input. → Apply `tab-updated` URL changes only when `data.id` matches the active tab; still update the background tab in the tab list.
- [Risk] A user may be editing while an external navigation occurs. → The committed page URL is authoritative once navigation state changes, so the edit is intentionally replaced in that case.

## Migration Plan

No data migration or dependency migration is required. Implement the renderer synchronization and tests, run the existing validation/test commands, then ship with the normal application release. Rollback consists of reverting the UI event-handling change; tab navigation behavior remains intact.

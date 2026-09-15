## Why

The browser URL input can remain at its initial value or at a previously typed URL even when the active page has navigated elsewhere. This makes the address bar misleading and is especially visible after navigation initiated by links, redirects, SPA/hash changes, back/forward actions, or switching tabs.

## What Changes

- Synchronize the URL input with the URL reported for the currently active tab.
- Apply synchronization to main-frame navigation, in-page navigation, history navigation, and active-tab switches.
- Keep user-entered text while it is being edited, but replace it with the committed active-page URL when navigation state changes.
- Add regression coverage for event-driven updates and tab changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `openspec/specs/tab-management`: Extend tab-state synchronization so the address bar reflects the active tab's current page URL.

## Impact

- `src/ui/NativeBrowserView.tsx`: address-bar state and tab event handling.
- `src/main/tabs.ts`: URL-bearing tab events and active-tab state notifications.
- Existing Electron IPC event contracts (`tabs-list` and `tab-updated`) may be clarified or extended without changing their existing fields.
- UI/unit tests will need coverage for navigation and tab switching; no new runtime dependency is expected.

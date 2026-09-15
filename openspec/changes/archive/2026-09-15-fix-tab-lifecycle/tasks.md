## 1. BrowserView lifecycle

- [x] 1.1 Register each newly created `BrowserView` with the main window and verify the view is attached exactly once in the tab lifecycle test
- [x] 1.2 Update tab selection to use the multi-view API while preserving bounds, active-tab state, and BrowserManager attachment, verifying that two independently loaded tabs can be alternated
- [x] 1.3 Update tab closing to remove and destroy only the target view, select a deterministic surviving tab when needed, and preserve the empty state, verifying active/background/last-tab close scenarios

## 2. IPC and new-window behavior

- [x] 2.1 Make `tab-create`, `tab-switch`, and `tab-close` validate their outcomes and return `success: false` for missing windows or invalid tab IDs, verifying the IPC contract with failure cases
- [x] 2.2 Route `window.open`/`target="_blank"` through the same create-and-select lifecycle as the new-tab button, verifying the new tab is active and previous tabs remain selectable
- [x] 2.3 Ensure tab-list notifications are emitted after each successful lifecycle transition and contain the complete surviving tab set, verifying UI state reconstruction from the event payload

## 3. UI integration and regression tests

- [x] 3.1 Verify the new-tab, tab-select, and tab-close controls invoke the correct preload APIs and remain usable when the agent is not busy, using the available UI or handler test coverage
- [x] 3.2 Extend main-process tests with mocked Electron views for manual creation, switching, link-created tabs, closing active/background tabs, and invalid operations, verifying the reported state and view calls
- [x] 3.3 Extend preload/IPC tests for success and failure result shapes, verifying renderer callers can distinguish completed operations from rejected operations

## 4. Validation

- [x] 4.1 Run `npm test` and verify all existing and new tests pass
- [x] 4.2 Run `npm run typecheck` and verify the TypeScript build has no errors
- [x] 4.3 Run lint for all changed TypeScript/TSX files and verify no new lint errors are introduced

## 1. Renderer synchronization

- [x] 1.1 Update `NativeBrowserView` to initialize and synchronize the URL input from the active tab in `tabs-list` events, verifying that selecting a tab displays that tab's current URL
- [x] 1.2 Update `NativeBrowserView`'s `tab-updated` handling to refresh the URL input only for the active tab while still updating background-tab metadata, verifying that background navigation cannot overwrite the visible URL
- [x] 1.3 Confirm navigation, redirect, hash/history changes, and back/forward flows use committed tab URLs without changing existing URL normalization, verifying behavior with the relevant event and handler tests

## 2. Regression coverage

- [x] 2.1 Add or extend UI test coverage for initial active-tab synchronization, main-frame navigation, and in-page navigation, verifying the input shows the event payload URL
- [x] 2.2 Add test coverage for tab switching, background-tab updates, and preservation of in-progress text when no navigation event occurs, verifying active-tab filtering and editing behavior

## 3. Validation

- [x] 3.1 Run `npm test` and verify all existing and new tests pass
- [x] 3.2 Run `npm run typecheck` and verify the TypeScript build has no errors

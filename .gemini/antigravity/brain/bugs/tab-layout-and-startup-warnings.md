# Tab layout, pinned-state and startup warning diagnosis

## Symptoms

- The tab context menu was clipped at the right edge of the sidebar.
- A pinned tab could disappear from the pinned area after activation or a title/favicon update.
- Multiple tab rows could overlap or compress their title and action elements.
- Opening a popup or floating menu briefly broke/reflowed the browser canvas before returning to normal.
- Development startup reported Rust `dead_code` warnings for test-only wrapper methods.

## Root causes

1. The context menu was rendered under the sidebar's overflow/backdrop containment instead of in a viewport-level portal.
2. Title/favicon handlers emitted a legacy `tabs-list` payload without `isPinned` and group metadata, replacing the canonical tab projection in the renderer.
3. The app rendered pinned tabs in a second, competing visual region; tab items also lacked minimum-width/flex constraints, and a primary click activated the tab twice (`pointerdown` plus `click`).
4. `start_task` and `action_result` are compatibility helpers used only by Rust unit tests; production uses the `*_with_limits`/`*_with_status` variants.
5. The icon watcher spawned `ts-node` through `shell: true`, which triggered Node's `DEP0190` security deprecation warning during `npm run dev`.
6. The tab menu was portaled into the renderer document, but Electron's native `BrowserView` always paints above renderer DOM; CSS `z-index` cannot change that surface order.
7. The overlay coordinator hid every native `BrowserView` immediately, before `capturePage()` had produced the replacement preview, causing an empty/native-surface transition on every popup open and clearing the preview before restoring the surface on close.

## Fix

- Portaled and viewport-clamped the context menu.
- Consolidated the pinned region in `TabBar`, centralized list publication through `notifyTabsList`, and included pin/group metadata in incremental updates.
- Added stable flex sizing/min-width rules and made primary activation single-shot.
- Marked test-only Rust wrappers with `#[cfg(test)]` so release/dev builds do not report dead code.
- Spawned the icon generator through the current Node executable without a shell.
- Registered the tab menu with the main-process overlay coordinator while it is open, temporarily replacing the live `BrowserView` with its verified page preview so the menu remains visible across the sidebar boundary.
- Coordinated overlay transitions around the page snapshot: keep the live surface until the fresh preview is available (with a bounded fallback), make the overlay cycle generation-safe, and restore the native surface before clearing the preview.

## Regression coverage

- `src/tests/tab_layout.test.ts` covers pinned/regular partitioning and viewport clamping.
- `src/tests/tab_layout.test.ts` also guards the native-surface overlay lifecycle used by the tab menu.
- `src/tests/tabs_shortcuts_and_reorder.test.ts` verifies that a pending snapshot does not hide/reflow the live `BrowserView` and that close restores it in the safe order.
- Existing tab, context-menu, typecheck, lint and full test suites remain part of validation.

## Google account sign-in

### Symptom

- Gmail's “Sign in” action opened a dark popup reporting “This browser or app may not be secure”.

### Root cause

- The default Electron session had its application tokens removed from the User-Agent, but persistent `persist:profile-*` sessions used by real tabs were not configured. Google could therefore still receive an Electron User-Agent from the active profile.
- Authentication requests were forced into a child popup. That surface did not expose the browser address/security indicator, so Google classified the OAuth request as an embedded user-agent (`disallowed_useragent`).

### Fix

- Apply the sanitized Chromium User-Agent to every profile partition when a tab is created, while retaining `sandbox`, `contextIsolation`, `nodeIntegration: false`, and `webSecurity: true`.
- Route Google authentication endpoints to a normal foreground tab, preserving the profile partition and its cookies. Nested/about:blank popup navigations are covered by the same routing rule; other providers retain the existing popup policy.

### Regression coverage

- `src/tests/security_config.test.ts` verifies application-token removal and partition-session User-Agent application.
- `src/tests/main.test.ts` verifies Google authentication is denied as an embedded popup and opened as a full browser tab, while non-Google popups retain their secure window options.

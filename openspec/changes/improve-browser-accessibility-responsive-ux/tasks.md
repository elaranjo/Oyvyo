## 1. Accessibility Infrastructure

- [ ] 1.1 Implement a parser/validator for `accessibility-matrix.md` A11Y-SURFACES-v1 and inventory every listed prior-change surface, state, keyboard path, name/state, focus transition, pointer-only action, and busy behavior; verify CI fails on missing owner, fixture ID, required dimension, duplicate, or stale row.
- [ ] 1.2 Implement reusable roving-tabindex, focus-origin/restoration, typeahead, Escape, and composite-widget controllers that defer to editable fields and platform modifiers; verify unit tests cover orientation, wrapping, disabled items, removal of the focused item, and shortcut conflicts.
- [ ] 1.3 Implement centralized deduplicated polite-status and urgent-alert announcements with stable event keys and throttled progress; verify fake-timer tests announce terminal states once and do not flood repeated progress.
- [ ] 1.4 Establish accessible design tokens for focus visibility, state contrast, target size, high contrast, reduced motion, and text scaling; verify automated contrast checks and style tests cover normal, hover, focus, selected, disabled, error, and busy states.

## 2. Semantic Widget Migration

- [ ] 2.1 Convert icon-only actions, navigation controls, omnibox, selects, and form fields to native semantics or complete accessible wrappers with localized names; verify DOM accessibility tests find no unnamed essential control.
- [ ] 2.2 Migrate tabstrip to `tablist`/`tab` behavior with single selection, roving tabindex, arrow navigation, activation, close-focus fallback, and named close actions; verify keyboard tests cover create, select, switch, close, and last-tab focus behavior.
- [ ] 2.3 Implement shared begin/move/commit/cancel reordering and connect both drag-and-drop and keyboard operation for tabs; verify both inputs produce the same persisted order and keyboard cancellation restores the snapshot with position announcements.
- [ ] 2.4 Migrate bookmarks and their reordering/menu operations to the same accessible widget and transaction patterns; verify keyboard-only tests open, reorder, cancel, remove, and restore focus without pointer events.
- [ ] 2.5 Migrate menus, dialogs, popovers, permission prompts, and settings surfaces to consistent focus entry, containment where modal, Escape, and trigger restoration; verify integration tests detect no focus escape into inert content or lost focus on close.
- [ ] 2.6 Convert the panel resize handle to an accessible separator with bounded keyboard increments and announced value; verify keyboard and pointer resizing share limits and expose the resulting width through accessibility state.
- [ ] 2.7 Add an accessible shortcut reference and surface shortcut labels in applicable menus, while suppressing destructive global character shortcuts in editable contexts; verify shortcut tests cover Windows/Linux and macOS modifier variants.

## 3. Responsive Layout State

- [ ] 3.1 Define and test the `wide`, `compact`, and `constrained` layout state derivation from available space, content minima, text scale, and input capabilities without user-agent sniffing; verify boundary and combined-constraint unit tests are deterministic.
- [ ] 3.2 Implement an action-priority registry and accessible overflow menu that keeps navigation, omnibox, and agent interruption directly reachable; verify resize tests move each secondary action exactly once and preserve name, state, shortcut, and focus.
- [ ] 3.3 Implement responsive toolbar/tabstrip/bookmark styling, adequate coarse-pointer targets, controlled scroll/overflow, high-contrast rules, and reduced motion; verify visual snapshots cover each layout mode at normal and elevated text scale.
- [ ] 3.4 Implement the agent panel as a resizable region in wide mode and a focus-managed overlay/sheet in compact modes, preserving conversation and logical focus across transitions; verify viewport-crossing tests retain state and keep close/abort controls reachable.

## 4. Renderer-to-BrowserView Layout Synchronization

- [ ] 4.1 Define a monotonic layout snapshot containing mode, toolbar height, effective panel width, overlay state, and available viewport; verify schema/ordering tests reject malformed and stale snapshots.
- [ ] 4.2 Replace piecemeal bounds updates with stabilized snapshot delivery and main-process application to the owning window's `BrowserView`; verify rapid-resize integration tests converge to the newest bounds without feedback loops.
- [ ] 4.3 Hide or disable interaction with native web content while a modal overlay covers it, restoring exact bounds/interactivity on close; verify real-window tests cannot click hidden web content through the agent sheet or dialogs.
- [ ] 4.4 Handle focus migration when controls move into or out of overflow and when the panel changes presentation; verify no transition moves focus to `body`, a hidden control, or an unrelated web page.

## 5. Granular Human-Agent Control

- [ ] 5.1 Replace the global busy boolean with a typed capability-lock matrix for target mutation, tab switch/close, window lifecycle, safe read-only actions, and settings; verify unknown actions default safely and lock resolution tests cover each agent state.
- [ ] 5.2 Publish accessible agent states for running, awaiting permission, interrupting, completed, and failed, with deduplicated announcements; verify state-machine tests preserve current focus except when a permission dialog legitimately requires it.
- [ ] 5.3 Keep a localized, named, keyboard-operable abort action directly available in every responsive mode and permission prompt; verify E2E tests interrupt from tabstrip, compact overlay, and keyboard-only flows without interacting with page content.
- [ ] 5.4 Apply locks per action and explain each unavailable conflicting action with an option to abort, while retaining safe navigation/read controls; verify concurrency tests block only target-invalidating operations and enable them immediately after abort completion.

## 6. Accessibility and Responsive Verification

- [ ] 6.1 Materialize deterministic fixtures for every A11Y-SURFACES-v1 row across declared viewport, 200% text, pointer, contrast, and motion dimensions; verify evidence metadata records matrix version, fixture ID, platform, inputs, and expected assertions.
- [ ] 6.2 Add automated DOM accessibility and keyboard suites for every matrix row; verify zero critical violations and complete keyboard paths in CI.
- [ ] 6.3 Add accessibility-tree assertions for roles, names, selected/expanded/disabled/value states, live regions, and destructive focus fallback; verify results against a real Electron window using the same fixture IDs.
- [ ] 6.4 Add deterministic visual coverage for wide/compact/constrained, coarse pointer, high contrast, reduced motion, 200% text, busy, and combined conditions; verify no critical control is clipped, overlapped, or hover-only.
- [ ] 6.5 Add real-window E2E for breakpoint crossing, BrowserView bounds, overlay z-order, keyboard reordering, focus restoration, all prior feature prompts/panels, and agent abort; verify no click-through, stale bounds, inaccessible interruption, or unregistered surface.
- [ ] 6.6 Perform manual screen-reader smoke tests as supplemental platform evidence and record blockers against matrix rows; verify manual results never replace missing automated evidence.
- [ ] 6.7 Run the A11Y-SURFACES-v1 gate and produce a machine-readable closure report; verify every prior-change row passes or is a rollout-blocking tracked failure.
- [ ] 6.8 Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `openspec validate improve-browser-accessibility-responsive-ux --strict`; verify every command succeeds before removing legacy adapters/global busy fallback.

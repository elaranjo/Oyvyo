## 1. Versioned Persistence Foundation

- [ ] 1.1 Depend on the `ProfileContext`, profile-store factory and resolved startup contract delivered by `add-browser-profiles-default-settings`; verify two test profile contexts resolve isolated namespaces and one of `new-tab | home-pages[] | restore` without this change persisting settings.
- [ ] 1.2 Define validated, versioned domain schemas for visits, session snapshots and recently closed tabs inside the supplied profile namespace; verify schema tests accept valid fixtures and reject foreign-profile data, credentials, private markers and malformed records.
- [ ] 1.3 Implement history/session domain stores through the external factory with atomic replacement, last-known-good recovery and monotonic migrations; verify tests simulate interrupted writes, old versions and corrupt files independently in two profiles.
- [ ] 1.4 Add URL canonicalization and sensitive-data sanitization shared by history, snapshots and import; verify unit cases cover userinfo, fragments, internal schemes, error pages and known secret query parameters.
- [ ] 1.5 Add bounded asynchronous write queues and non-sensitive diagnostics; verify persistence failure tests keep navigation responsive and emit only allowed diagnostic fields.

## 2. Browser History Capture and Retention

- [ ] 2.1 After Group 1, connect confirmed main-frame navigation, redirect completion and title updates to the history service using the window's trusted `ProfileContext`; verify integration tests record only the final valid destination in the owning profile for normal, redirect, reload, SPA and failed-navigation cases.
- [ ] 2.2 Implement transition metadata, URL/time aggregation and visit counters; verify repeated visits update counts and time bounds without collapsing unrelated visits incorrectly.
- [ ] 2.3 Exclude internal, error and future private contexts before persistence; verify negative tests leave the store unchanged for each excluded context.
- [ ] 2.4 Implement configurable temporal and volume retention with oldest-first pruning; verify a deterministic clock/volume test preserves recent entries and removes only out-of-policy records.

## 3. History Query, Deletion and UI

- [ ] 3.1 Expose validated, paginated IPC that derives `ProfileContext` from the sender for chronological listing and bounded title/URL search; verify large-fixture and cross-profile tests return stable cursors, newest-first ordering, correct matches and no foreign records.
- [ ] 3.2 Implement item, interval and full deletion transactions and invalidate suggestion/cache derivatives; verify post-commit queries and derived suggestions contain none of the deleted visits.
- [ ] 3.3 Build the searchable history surface with grouping, incremental loading, empty/error states and confirmations; verify component tests cover search, pagination and every deletion scope.
- [ ] 3.4 Connect navigation from a history result without mutating the query state unexpectedly; verify a UI integration test opens the selected destination and returning to history preserves the expected view.

## 4. Session Serialization and Atomic Snapshots

- [ ] 4.1 After Group 1, add a serializable public tab/window representation preserving order and active selection without runtime objects or credentials; verify snapshot tests compare multi-window state and sanitized URLs.
- [ ] 4.2 Emit dirty events for create, close, reorder, activate and committed navigation and debounce atomic snapshots; verify event-burst tests produce one valid final snapshot without main-thread blocking.
- [ ] 4.3 Add bounded final flush and clean-shutdown marker handling; verify normal exit is marked clean while forced termination retains a recoverable prior snapshot.
- [ ] 4.4 Implement the limited recently-closed log and reopen command, excluding private/invalid targets; verify close/reopen order, capacity eviction and exclusion cases in integration tests.

## 5. Startup and Crash Recovery

- [ ] 5.1 Consume the resolved `new-tab | home-pages[] | restore` union from `browser-default-settings` without storing or editing it; verify each mode opens the expected profile window/tab order and an invalid/missing value falls back in memory to `new-tab`.
- [ ] 5.2 Restore valid snapshots incrementally, preserving order and active tab while isolating invalid entries; verify one invalid tab does not prevent other windows and tabs from restoring.
- [ ] 5.3 Detect unclean shutdown and present restore/discard without overwriting the recoverable snapshot first; verify both user choices in crash-relaunch tests and confirm discard starts cleanly.
- [ ] 5.4 Add corrupt/incompatible snapshot fallback and recovery notification; verify corrupted fixtures launch a functional safe tab and preserve only sanitized diagnostics.
- [ ] 5.5 Add only recovery messaging and integration adapters for the settings-owned startup choice; verify component/launch tests apply externally saved settings while repository checks find no duplicate startup preference UI or store in this change.

## 6. Idempotent Browser Import

- [ ] 6.1 Convert imported Chromium timestamps, URLs and visit fields into the canonical history model in bounded batches; verify importer fixtures cover supported timestamp variants and invalid rows.
- [ ] 6.2 Implement deduplication/merge keys and counters for added, merged, ignored and failed entries; verify importing the same profile twice does not increase visit totals.
- [ ] 6.3 Persist valid history alongside bookmarks with partial-failure isolation; verify corrupt history rows do not roll back valid bookmarks or other visits.
- [ ] 6.4 Update import UI to show structured history results and partial errors; verify component tests render all counters and preserve prior bookmarks behavior.

## 7. End-to-End Reliability and Privacy Gate

- [ ] 7.1 Integrate full-history deletion with optional removal of recently closed targets while leaving open tabs intact; verify an end-to-end test confirms the selected scopes and no deleted target reappears after restart.
- [ ] 7.2 Run retention, import-twice, multi-window restore, forced-crash, corrupt-store and persistence-failure scenarios against a temporary profile; verify every scenario reaches its specified observable state.
- [ ] 7.3 Run the full unit, integration and packaging suites after Groups 1–6; verify all commands pass, two profiles never exchange history/session data and a fresh profile starts without legacy data or migration errors.

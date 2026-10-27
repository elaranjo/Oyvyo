## 1. Download Domain and State Machine

- [x] 1.1 Depend on `ProfileContext`, profile-store factory and resolved download preferences from `add-browser-profiles-default-settings`; verify two profile fixtures resolve isolated stores/directories and this change creates no duplicate settings schema.
- [x] 1.2 Define validated download domain records, opaque IDs, terminal/transient states and allowed transitions; verify table-driven tests cover every valid transition and reject every incompatible command.
- [x] 1.3 Implement the main-process coordinator with trusted profile/private context and runtime references separated from serializable snapshots; verify mocked events update one stable item and reject cross-context access.
- [x] 1.4 Attach `will-download` listeners to every managed persistent and private session and detach them on teardown; verify integration tests capture one item per session event with no duplicate listeners.
- [x] 1.5 Implement throttled progress, speed estimation and immediate state-transition publication; verify fake-clock tests bound UI update frequency while never delaying terminal events.

## 2. Destination and File Safety

- [x] 2.1 After Group 1, implement filename sanitization and containment within the configured downloads directory; verify traversal, reserved-name, invalid-character and overlong-name fixtures cannot escape the directory.
- [x] 2.2 Implement deterministic collision resolution without silent overwrite; verify repeated identical names reserve distinct targets and preserve pre-existing file contents.
- [x] 2.3 Consume automatic-destination and ask-before-saving values already resolved by `browser-default-settings`, treating dialog cancellation consistently; verify both preference paths while repository checks find no duplicate preference persistence.
- [x] 2.4 Evaluate scheme, origin, filename/type and runtime danger signals before promoting an item; verify unsafe URLs and risky controlled fixtures reach blocked/confirmation states rather than completed.

## 3. Transfer Controls and Recovery

- [x] 3.1 Implement pause, resume and cancel through coordinator state validation; verify supported operations update runtime and model together and invalid-state commands leave both unchanged.
- [x] 3.2 Clean up or explicitly quarantine partial files on cancellation and failure; verify temporary-file tests never present partial content as a completed file.
- [x] 3.3 Implement retry as a new item linked to the prior attempt with sanitized reusable metadata; verify retry preserves history, uses a new ID and does not reuse secrets.
- [x] 3.4 Reconcile non-terminal items after restart as interrupted and expose resume only when confirmed possible; verify restart fixtures never report a false completion or unsupported resume.

## 4. Persistent History

- [x] 4.1 Define and implement versioned download metadata through the profile-store factory, excluding cookies, headers, userinfo and known URL secrets; verify serialization/migration tests isolate two profiles and reject sensitive fields.
- [x] 4.2 Persist state transitions and relationships atomically without blocking progress handling; verify forced-write interruption leaves a readable last-known-good history.
- [x] 4.3 Reconcile file existence lazily for completed items and update availability; verify external deletion is detected on open/show without scanning unrelated paths.
- [x] 4.4 Implement remove-item and clear-history operations that never delete downloaded files; verify metadata disappears while fixture files remain byte-identical.

## 5. Restricted IPC and System Actions

- [x] 5.1 Expose paginated snapshots/events and enumerated commands by opaque item ID through preload; verify contract tests reject unknown commands, oversized queries, arbitrary paths and unknown IDs.
- [x] 5.2 Implement open-file and show-in-folder by resolving only the internally registered completed target; verify missing files return a structured error and no caller-supplied path reaches OS APIs.
- [x] 5.3 Add sender/session authorization and lifecycle cleanup for download subscriptions; verify an untrusted webContents cannot list or control items and closed windows leave no subscribers.

## 6. Download User Experience and Settings Integration

- [x] 6.1 Build toolbar/shelf feedback for new, active, completed, failed and blocked items with accessible status announcements; verify component tests cover every state and keyboard focus flow.
- [x] 6.2 Build the paginated downloads panel with progress, speed, size, origin, destination and valid contextual actions; verify component tests hide incompatible controls and dispatch only ID-based commands.
- [x] 6.3 Integrate the settings UI owned by `browser-default-settings` through its read/update contract without adding controls or storage owned here; verify changing that external preference affects the next download and invalid resolved values fail safely.
- [x] 6.4 Present risk confirmation, missing-file, partial-failure and retry feedback without claiming success early; verify UI integration tests match coordinator-confirmed outcomes.

## 7. End-to-End Download Gate

- [x] 7.1 Implement last-private-context close handling that prompts cancel versus continue in a navigation-free transient host; verify cancel tears down transfers and continue keeps only existing items until terminal before destroying the partition.
- [x] 7.2 Verify completed private files remain on disk while private origin, URL, path metadata, item history and references never enter persistent profile stores or diagnostics after teardown.
- [x] 7.3 Exercise success, pause/resume, cancel, retry, collision, dangerous filename, app restart and externally removed file using a controlled local server and two temporary profiles; verify each final model/UI/file state and profile isolation matches the spec.
- [x] 7.4 Run privilege-negative and private-leak tests for traversal, arbitrary open/show, cross-profile/private IDs, unsafe schemes and close-last-private-window choices; verify attempts are denied and persistent stores contain no private download metadata.
- [x] 7.5 Run full unit, integration and packaging suites after Groups 1–6; verify all commands pass and packaged startup registers download handlers exactly once.

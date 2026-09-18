## 1. Dependency Contracts

- [ ] 1.1 Gate implementation on `internal-page-registry`, profile foundation, `tab-productivity` MediaState, and accessibility contracts; verify missing/incompatible versions yield explicit unavailable states and no substitute owner/router.
- [ ] 1.2 Add contract tests proving this change neither writes audible/muted fields nor registers an internal scheme; verify only reader descriptor registration and MediaState subscription occur.

## 2. Extraction and Reader Mode

- [ ] 2.1 Implement versioned allowlisted document extraction/sanitization bound to profile/tab/document generation; verify semantic and malicious fixtures reject executable/unsafe/form content.
- [ ] 2.2 Register reader descriptor, assets, CSP additions, and minimal preload in `internal-page-registry`; verify duplicate/unknown routes fail and content has no Node/general IPC.
- [ ] 2.3 Implement eligibility, reversible enter/exit, source identity, semantic rendering, and profile preferences; verify accessible E2E retains original URL/content and reports failure without partial reader output.

## 3. LibreTranslate-Compatible Provider

- [ ] 3.1 Define versioned provider config and validate HTTPS endpoint, optional API credential handling, timeout, limits, and supported languages; verify production rejects HTTP and UI clearly reports unconfigured/invalid state.
- [ ] 3.2 Implement the HTTP LibreTranslate-compatible adapter with cancellation, batching, response validation, stable segment reconstruction, and no silent fallback; verify a reusable contract suite covers success, auth/network error, timeout, malformed data, ordering, and cancel.
- [ ] 3.3 Implement payload minimization and sentinel scanning that excludes forms, editable regions, attributes, credentials, storage, and non-body data; verify mock server captures only expected text segments and logs contain no page text.
- [ ] 3.4 Implement profile-scoped consent tied to endpoint identity and invalidate it on endpoint change; verify refusal sends zero requests and acceptance names the remote host before first transmission.
- [ ] 3.5 Add accessible translation UI for configure, unavailable, detect/manual source, target, translating/cancel, translated/original, and retry; verify keyboard/screen-reader tests cover every state.
- [ ] 3.6 Add E2E with a controlled LibreTranslate-compatible server/mock for consent, request shape, reconstruction, cancellation, unavailable, and original restoration; verify production HTTPS policy remains enforced outside harness.

## 4. Playback and Picture-in-Picture

- [ ] 4.1 Subscribe to versioned MediaState from tab productivity and map active session to controls without copying audio/mute ownership; verify stale/missing snapshots disable commands.
- [ ] 4.2 Implement play/pause commands with ack plus snapshot reconciliation; verify page refusal, autoplay/DRM restriction, navigation race, and successful state changes.
- [ ] 4.3 Implement gesture-bound native picture-in-picture tied to tab/session/document generation; verify unsupported media, tab close, crash, and navigation clear pending/active UI.
- [ ] 4.4 Apply accessibility primitives to controls and compact/overflow layouts; verify controls remain named, keyboard operable, and available in declared responsive modes.

## 5. Verification

- [ ] 5.1 Run cross-feature E2E for reader+translation and tab-productivity+media controls; verify CSP/profile isolation, exact original restoration, single MediaState owner, and no orphan PiP.
- [ ] 5.2 Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `openspec validate add-reading-translation-media-tools --strict`; verify all commands succeed with prerequisite contract versions pinned.

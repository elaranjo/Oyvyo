## 1. Foundation Integration

- [ ] 1.1 Declare executable prerequisites on `restore-browser-security-boundaries` and `establish-browser-profile-foundation`; verify startup refuses this feature when foundation contracts/version are unavailable.
- [ ] 1.2 Register the versioned browser-settings store with the profile storage factory and add its legacy adapter; verify settings migrate to `Default` without this change reading registry paths directly.
- [ ] 1.3 Add sender-scoped settings/admin IPC using foundation authorization; verify two windows read/write only their own settings and forged profile payloads fail.

## 2. Canonical Preference Models

- [ ] 2.1 Implement the discriminated `new-tab | home-pages | restore` startup schema and URL/list validation; verify invalid combinations, empty home lists, unsafe URLs, ordering, and round-trip persistence.
- [ ] 2.2 Implement the versioned search-provider catalog, HTTPS template validation, selected provider, and pure query URL builder; verify contract tests pass without importing omnibox code.
- [ ] 2.3 Implement download directory and `askEveryTime` preferences with platform-aware validation; verify contract tests pass without importing `will-download` or download lifecycle code.
- [ ] 2.4 Implement bounded font/zoom preferences and default-browser platform adapter; verify validation and supported/unsupported/external-confirmation cases.

## 3. Startup Orchestration Without Cycles

- [ ] 3.1 Define optional `NewTabProvider` and `SessionRestoreProvider` consumer interfaces; verify the settings/startup module has no imports from new-tab, omnibox, history-session, or download features.
- [ ] 3.2 Implement deterministic startup dispatch for all three modes, including explicit restore-to-new-tab fallback; verify mock-adapter tests cover provider present, absent, empty session, failure, and ordered home pages.
- [ ] 3.3 Add integration adapters only where consumer changes already exist, keeping registration optional; verify removing each adapter still leaves this change's test suite and build complete.

## 4. Profile Administration UX

- [ ] 4.1 Implement accessible profile indicator/selector using foundation list/create/rename/open contracts; verify keyboard UI tests and simultaneous windows retain their own identity.
- [ ] 4.2 Implement confirmed deletion orchestration using foundation pending state, open-window guard, handle close, partition/store cleanup, and retry; verify failure never removes the UI entry prematurely.
- [ ] 4.3 Implement profile-scoped settings UI for startup, home-pages list, search catalog, download prefs, content appearance, and default-browser state; verify each control persists only in the sender profile.

## 5. Independent Completion Verification

- [ ] 5.1 Run tests with omnibox, download manager, new-tab page, and session restore adapters replaced by absent mocks; verify all canonical schemas, UI, and fallback startup behavior remain complete.
- [ ] 5.2 Run a two-profile E2E covering create, rename, open/focus, settings isolation, guarded delete, and retry; verify foundation boundaries remain intact.
- [ ] 5.3 Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `openspec validate add-browser-profiles-default-settings --strict`; verify all commands succeed.

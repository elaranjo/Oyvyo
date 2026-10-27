## 1. Security Prerequisite and Core Schemas

- [x] 1.1 Add an executable prerequisite check for `restore-browser-security-boundaries` invariants before profile rollout; verify startup/test mode refuses multi-profile initialization when SOP, TLS, sandbox, or trusted IPC invariants are disabled.
- [x] 1.2 Define versioned schemas for profile metadata, registry, migration checkpoints, store manifests, and immutable `ProfileContext`; verify tests reject malformed IDs, path-like identities, unknown future versions, partial writes, and invalid status transitions.
- [x] 1.3 Implement atomic registry read/write with last-known-good recovery and opaque ID generation; verify restart and injected-interruption tests preserve the last committed registry.

## 2. Context and Electron Partitions

- [x] 2.1 Implement the window-context registry and lifecycle cleanup keyed by trusted `webContents`; verify two simultaneous windows resolve different contexts and destroyed senders are removed.
- [x] 2.2 Make window, tab, popup, background-content, and BrowserView factories require/inherit `ProfileContext`; verify construction without context fails and child content receives the owner context.
- [x] 2.3 Implement the validated persistent-partition resolver with no public arbitrary-string entry point; verify the same profile resolves stably, different profiles differ, and crafted renderer payloads cannot select a partition.
- [x] 2.4 Bind BrowserManager/CDP active targets to window and profile context rather than a global profile; verify concurrent-profile integration tests act only on the intended tab.

## 3. Versioned Profile Storage

- [x] 3.1 Implement the consumer store-manifest registration phase before profile bootstrap; verify duplicate kinds, late registration, missing migrations, and incompatible versions fail explicitly.
- [x] 3.2 Implement profile-scoped atomic storage handles derived from validated ID, store kind, and schema version; verify two profiles using the same store kind cannot observe or overwrite each other.
- [x] 3.3 Add migration/checkpoint hooks and corruption handling to the storage factory; verify incomplete and future-version stores remain untouched and return typed recovery errors.
- [x] 3.4 Expose deterministic handle-close and resource-enumeration primitives for later profile deletion; verify all handles for one profile close without affecting another profile.

## 4. Default Migration Coordinator

- [x] 4.1 Inventory legacy stores currently present and register copy/validation adapters without importing feature modules into the foundation; verify a manifest test identifies every eligible legacy store or an explicit preserved-for-later entry.
- [x] 4.2 Implement fresh-install creation and upgraded-install `Default` creation with per-domain checkpoints; verify both paths produce one valid initial profile.
- [x] 4.3 Implement copy, validation, final marking, and idempotent resume while preserving legacy sources; verify fault injection at every checkpoint resumes without duplication or source deletion.
- [x] 4.4 Add transitional fallback/rollback behavior for `Default`; verify a failed rollout can reopen legacy data without merging data created under other profile IDs.

## 5. Profile-Scoped IPC

- [x] 5.1 Add an IPC wrapper that resolves `ProfileContext` only from the registered sender and passes it internally to handlers; verify valid senders receive their own context without submitting a profile ID.
- [x] 5.2 Migrate existing profile-sensitive IPC registrations to the wrapper or explicitly classify them as global; verify a registry test fails when a new sensitive handler lacks classification.
- [x] 5.3 Reject unknown/destroyed senders and payload attempts to redirect access, returning uniform sanitized errors; verify negative tests cannot enumerate profile IDs, paths, stores, or existence.
- [x] 5.4 Publish a typed consumer contract for history, bookmarks, permissions, downloads, credentials, settings, and future features; verify contract fixtures register independently with no imports among consumers.

## 6. Foundation Verification

- [x] 6.1 Add a two-profile real-browser test covering same-origin cookies, cache/site storage, popup inheritance, profile-scoped IPC, and store handles; verify no sentinel crosses the boundary.
- [x] 6.2 Add upgrade matrices for fresh install, complete legacy data, absent optional features, partial checkpoint, corrupted registry, and rollback; verify every case produces the documented deterministic result.
- [x] 6.3 Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `openspec validate establish-browser-profile-foundation --strict`; verify every command succeeds before downstream profile features consume the foundation.

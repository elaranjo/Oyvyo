# Browser lifecycle and recovery runbook

## Data kept per profile

Persistent browser profiles keep session and history records in the Rust sidecar
store and in the profile JSON store. The JSON files are wrapped in a versioned
envelope and live under the profile directory. Session snapshots contain
restorable windows, ordered tabs, the active tab index, bounds, groups, and the
clean-exit flag. History is keyed by canonical URL and retains visit time,
count, title, and transition metadata. Private partitions are excluded from
session snapshots and history writes.

The session and history schemas currently have version 2 and version 1,
respectively. Each session snapshot carries a monotonic revision and SHA-256
checksum. Startup validates the profile, schema, and checksum, compares revision
first and timestamp second, selects the newest readable copy, and reconciles
the other copy. If equal revisions and timestamps contain different data,
startup fails visibly with a conflict instead of choosing silently.
When an older JSON store is imported into the sidecar for the first time, the
original JSON is copied to a SHA-256-named `.pre-sqlite-<digest>.bak` file and
verified before migration continues.

## Window ownership and lifecycle map

Each browser window is bound to one `ProfileContext` before its UI loads. Tabs
are keyed by their owning window and partition in `TabDomain`; profile switch,
session restore, tab-to-window, and private-window flows create/register that
owner before creating or transferring tabs. `WindowContextRegistry` tracks a
separate lifecycle revision for every window:

```text
opening -> active -> closing -> closed
                    ^      |
                    +------+
                    cancel close / persistence failure
```

`switchToTab` activates only the bound owner. A close attempt enters `closing`;
a cancelled page prompt or failed durable snapshot returns that window to
`active`. A successful close snapshots only windows from the matching profile,
then the `closed` callback removes only tabs and permissions owned by that
window. Private windows never enter persistent snapshots. Process shutdown is
started only after Electron reports that no browser windows remain.

Creation paths: startup/main window (`createMainWindow`), profile selection
(`registerSwitchHook`), session restore (`resolveRestoredWindowId`), moved tab
(`openTabInNewWindow`), and private window (`openPrivateWindow`). Teardown is
coordinated by `attachWindowCloseCoordinator` and each owner's `closed`
callback; persistence is in `SessionCoordinator`/`SessionStore`, and history
flush/retention is in `HistoryService`/`HistoryStore`.

## Normal close and crash recovery

On a normal application shutdown, pending debounced session saves are drained
first. The application captures every registered, non-private window grouped
by profile, preserving tab order and active selection, then writes the clean
shutdown snapshot. History stores flush before the sidecar stops. A failed
snapshot or history write rejects the flush and leaves the previous confirmed
copy available; the application must not report a cleanly persisted snapshot.

After an unclean exit, open the profile's recovery prompt and choose whether to
restore the last confirmed session. Restoring opens only the saved URLs and tab
metadata; web page in-memory state is not recovered. Private windows are never
restored.

## Support procedure

1. Close Oyvyo and make a full copy of the affected profile directory before
   changing any file. Keep the original copy untouched.
2. Record the profile ID and preserve both the sidecar database and the JSON
   stores, including any `.bak` and `.pre-sqlite-*.bak` files.
3. Reproduce recovery against the copy using the session/history store tests:
   `src/tests/session_store_and_serializer.test.ts` and
   `src/tests/history_session_foundation.test.ts`. These tests use temporary
   profile directories and cover a stale primary, a newer JSON fallback, and
   injected primary-write failures.
4. Confirm the recovered profile ID, window/tab count, tab order, active tab
   index, and history count before replacing any production data.
5. To roll back a migration, stop the app, preserve the failed copy, then
   restore the verified `.pre-sqlite-<digest>.bak` JSON file to a separate
   profile copy. Do not overwrite the only copy of the sidecar database.
6. Reopen the separate copy and verify the expected tabs and history before
   returning it to the user.

## Limits and escalation

If both stores are unreadable, or two candidate snapshots have indistinguishable
timestamps but different contents, keep both files and escalate with the
profile copy. Do not hand-edit the database or choose a snapshot based only on
its filename. This implementation does not yet provide a conflict-resolution
dialog or a verified installed-app recovery journey across all supported
platforms.

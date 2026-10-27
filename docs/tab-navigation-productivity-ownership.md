# Tab navigation and productivity ownership matrix

This matrix is the implementation boundary for `complete-tab-navigation-and-productivity`.

| Concern | Single owner | Consumers | Durable? |
|---|---|---|---|
| Live BrowserView/webContents, popups and debugger handles | `src/main/tabs.ts` runtime adapter | BrowserManager, page tools | No |
| Tab metadata, order, active tab, groups, pin and batch invariants | `src/main/tab_domain.ts` | IPC, renderer projector, session coordinator | Partly |
| Basic `MediaState` (`audible`, `muted`, document generation/revision) | Tab domain/runtime adapter | reading/media tools, renderer | `muted` only |
| Session snapshots and recently closed entries | `src/session/*` | startup/restore, tabs | Yes, sanitized |
| Profile/window/partition authorization | `windowContextRegistry` and profile services | every tab command | Context only |
| BrowserManager CDP target | `BrowserManager` with tab runtime callbacks | agent/perception | No |
| Bookmark tree and persistence | `BookmarksService`/`BookmarksStore` | tab batch-save command, UI | Yes, sanitized |
| Browser defaults (last-tab policy, opening mode, MRU/overflow) | profile settings service | tab domain/UI | Yes |
| Navigation URL resolution and origin security | omnibox/navigation services | tab creation and browser controls | URL only |

The older `improve-tab-productivity` change is treated as superseded planning input. It is not a second runtime owner. `add-reading-translation-media-tools` consumes the basic media contract and cannot write `audible` or `muted`; session recovery remains the only owner of durable tab snapshots.

`browserTabs` in `src/main/tabs.ts` remains a compatibility/runtime lookup mirror for existing integrations. It is never the authority for ordering, active selection, ownership, groups or persistence: those mutations and decisions go through `tabDomain`, and the mirror is rebuilt only after an authoritative reorder so legacy iteration consumers keep their historical behavior.

## Invariants and error codes

- `NOT_FOUND`: referenced tab, window or group does not exist.
- `UNAUTHORIZED_CONTEXT`: target belongs to another profile, partition or window scope.
- `STALE_REVISION`: the command was prepared against an older collection/document revision.
- `INVARIANT_VIOLATION`: duplicate ownership, invalid active tab, invalid group membership or broken pin boundary.
- `INVALID_ARGUMENT`: malformed URL, identifier, group, color, policy or operation.
- `PRIVATE_CONTEXT`: private data was sent to a common store/index.
- `LAST_TAB_POLICY`: the command needs the resolved last-tab policy before closing a window.

Every mutating command validates before publishing, updates the authoritative collection revision, retargets CDP when needed, and emits one coherent snapshot. Runtime objects and transient audio never enter persistence.

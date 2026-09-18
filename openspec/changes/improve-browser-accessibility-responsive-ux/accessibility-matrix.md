# A11Y-SURFACES-v1

This manifest is the reproducible coverage source for browser chrome and trusted internal pages. Every row requires: accessible name/role/state assertions, keyboard-only path, focus entry/exit/destructive fallback, live-state announcement policy, contrast at all interaction states, reduced-motion/high-contrast behavior, 200% text scale, coarse pointer, and wide/compact/constrained layouts unless marked not applicable with a test-backed reason.

| Surface owner | Required surfaces/states | Evidence fixture ID |
|---|---|---|
| Core tab management | tabstrip, create/select/close/reorder, loading, empty/last-tab | `a11y-tabs-*` |
| `add-browser-history-session-recovery` | history search/delete, recently closed, restore/crash prompts | `a11y-history-session-*` |
| `add-site-permissions-privacy-controls` | site info, permission prompt/settings, clear-data, private state | `a11y-permissions-*` |
| `add-web-download-management` | shelf/panel, progress, pause/resume/cancel/error/danger prompts | `a11y-downloads-*` |
| `complete-bookmarks-new-tab-experience` | star editor, bookmark tree/bar, import/export, new-tab page | `a11y-bookmarks-newtab-*` |
| `upgrade-omnibox-navigation-experience` | edit/suggestions/selection, security, loading/stop, errors | `a11y-omnibox-*` |
| `add-everyday-browser-tools` | find, zoom, print/save, context menus and system dialogs | `a11y-everyday-*` |
| `improve-tab-productivity` | pinned/grouped/overflow/search/context menu/audio/mute/batch operations | `a11y-tab-productivity-*` |
| `add-browser-profiles-default-settings` | profile selector/lifecycle/delete, all settings and validation | `a11y-profiles-settings-*` |
| `add-password-manager-autofill` | unavailable gate, save/update/never prompt, metadata manager/delete, fill offer | `a11y-passwords-*` |
| `add-reading-translation-media-tools` | reader controls/page, translate consent/unavailable/progress/original, play/pause/PiP | `a11y-reading-media-*` |
| Agent control | running/permission/interrupting/completed/failed, abort, granular locks | `a11y-agent-*` |

## Reproduction Contract

- The matrix version, fixture ID, viewport, text scale, pointer mode, color scheme/contrast, motion preference, platform, and expected accessibility-tree assertions are recorded with each run.
- Automated evidence is produced by DOM semantics tests, Electron accessibility-tree assertions, keyboard E2E, and deterministic visual snapshots.
- Manual screen-reader smoke results are additional platform evidence, never a substitute for automated checks.
- Adding or materially changing a surface requires a matrix version change or a backward-compatible new fixture row.
- A missing row, missing expected state, stale fixture, or critical violation fails the accessibility gate.

# Browser task overlay and navigation lockup

## Symptoms

- After an agent task, the live browser page could remain replaced by a stale captured image, leaving the Chromium view unavailable for further interaction.
- A capture started while an overlay was opening could finish after it closed and restore the stale image.
- Navigation could be attempted with empty, malformed, or blocked input; some paths reported success before Chromium completed the load, and one renderer path navigated twice.
- Development could launch Electron with an outdated Rust sidecar, and an expected sidecar stop during credential restart was logged as an unexpected failure.

## Root causes and fixes

- Overlay state had no diagnostics, stale entries could survive UI teardown, and asynchronous captures had no generation guard. Overlay owners now clear state on unmount, the bookmarks manager has a single owner, task start clears stale overlays, and late captures are discarded. Logs identify overlay IDs and transitions.
- A renderer can still send a delayed overlay activation after task start. The main process now rejects overlay activations while the agent is busy, and bounds calculation independently guarantees the native BrowserView stays live for the full task.
- Navigation entry points now resolve and validate destinations before loading. The Electron navigation IPC awaits `loadURL` and returns its real error. Browser action navigation uses the same resolver and surfaces Chromium `errorText`. The renderer no longer issues a second navigation after IPC already handled it.
- Development startup builds and selects the current `target/debug` sidecar unless `OYVYO_AGENT_BIN` explicitly overrides it. Startup logs the selected executable and negotiated capabilities. A clean expected shutdown no longer emits an error.
- The browser smoke test now drives the real sidecar action loop through a deterministic local Ollama protocol fixture for action selection, then exercises actual Chromium/CDP clicks, autocomplete, calendar and visual grounding paths. This avoids model sampling variance while retaining real browser execution.

## Prevention

- Keep one owner per overlay ID and clear renderer-owned overlays during unmount.
- Guard asynchronous page captures with an overlay/tab generation.
- Validate resolved destinations at every browser navigation boundary and await Chromium load results.
- Report the actual sidecar executable and handshake capabilities at startup.

## Verification

- Overlay unit coverage checks simultaneous overlays, agent-start recovery, and late capture suppression.
- Navigation tests check empty/blocked destinations and Chromium error reporting.
- `npm test`, `npm run typecheck`, `npm run smoke:sidecar -- target/debug/oyvyo-agent`, and `npm run smoke:browser` are run for the final change.

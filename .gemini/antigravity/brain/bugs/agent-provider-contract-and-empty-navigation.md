# Browser agent provider and empty-navigation failures

## Symptoms

- The external action planner returned JSON wrapped as `{"action": {...}}`; Rust deserialization rejected the outer `action` key and the task stopped before executing a browser action.
- Runtime logs reported that the Rust sidecar lacked provider adapters and `profile.storage`, even though the current sidecar source implements and advertises those capabilities. The dev backend only watched TypeScript compilation, so a Rust binary could remain stale when launched outside the npm `predev` lifecycle.
- Search/navigation entry points could forward an unresolved or empty target to Electron `loadURL`, producing `ERR_INVALID_URL`.

## Root causes and fixes

- The action parser accepted only a top-level `AgentActionCommand`. It now also accepts one explicit `action` envelope and validates the nested action with the same strict Rust type. The prompt documents both accepted shapes; action selection remains entirely model-driven.
- `dev_backend.cjs` now builds the debug sidecar before starting Electron, ensuring the running app uses the current Rust protocol and capabilities.
- Saved `gemma4:31b-cloud` selections paired with the legacy localhost default now migrate to `https://ollama.com`; explicitly configured remote endpoints remain unchanged. This prevents the cloud-tagged model from being sent to the local Ollama endpoint by default.
- Laya gates now classify the normal startup-warming state separately from backend failures. They retain their configured fallback without opening the failure circuit or logging a false inference error.
- Omnibox resolution now exposes a navigable target only for valid URL/search results with a non-empty resolved URL. Navigation IPC and new-tab search return without calling `loadURL` when resolution is empty or blocked.

## Prevention

- Keep browser action schema and provider response parsing tests at the Rust sidecar boundary.
- Ensure development startup builds the Rust executable used by the Electron process.
- Route every browser navigation through `getNavigableUrl` before calling Electron.

## Verification

- Regression tests cover flat and enveloped actions, strict rejection of unsupported fields/actions, and empty/blocked/malformed navigation results.
- Full verification results are recorded in the corresponding task response.

# Laya decision model

Laya is an optional, local decision layer for the browser agent. It complements
the existing controller model and Qwen2-VL visual scouting; it does not replace
either model, create browser commands, change permissions, or assert task
success. The legacy agent path remains the fallback whenever Laya is disabled,
uncertain, unavailable, or fails.

## Runtime and lifecycle

The pinned English ONNX bundle is downloaded only after an explicit preparation
request and is cached under Electron's `userData/models/laya` directory. The
runtime verifies every artifact's size and SHA-256 hash before atomic promotion
from a temporary file. Lifecycle diagnostics are exposed through the preload
APIs `getLayaStatus`, `prepareLaya`, and `unloadLaya`.

The lifecycle states are `unavailable`, `downloading`, `verifying`, `loading`,
`ready`, `unloading`, and `error`. Laya is loaded lazily and can be unloaded to
release memory. The model is not downloaded or loaded when its mode is `off`.

## Modes and safety boundaries

- `off`: no Laya inference; the existing agent loop is unchanged.
- `shadow`: Laya runs for telemetry, but the legacy branch always executes.
- `active`: only validated, high-confidence branches may influence bounded
  control flow; low confidence and failures fall back to the legacy path.

Promotion to `active` is intentionally conservative: confidence must be at
least 0.90, fallback rate must remain at or below 5%, and disagreement with
the legacy path must remain at or below 10%. Tests fail closed to `defer` when
these criteria are not met.

All operational instructions sent to the decision model use
`instructionLanguage: 'en'`. User/browser state is a separate sanitized field.
State sent to Laya excludes credentials, sensitive form values, raw screenshots,
full page content, and unbounded history. Decision output cannot authorize an
action, mutate an `ActionCommand`, alter risk, or claim success without the
existing validation, permission, and evidence checks.

## Configuration and rollback

Settings are persisted in the `laya` object with `mode`, `checkpoint`, and
per-gate thresholds (`preExecution`, `postObservation`, and `loopRecovery`).
Existing profiles migrate with mode `off` by default. To roll back, set mode
to `off` and unload the model; no controller or Qwen2-VL setting needs to be
changed. Re-enabling requires an explicit prepare operation.

## Diagnostics

Decision telemetry records only gate, proposed/effective branch, confidence,
threshold, latency, model variant, and fallback reason. It must not contain raw
state, page text, screenshots, credentials, or user content. The cache and
artifact integrity failures are reported through the Laya status API and do not
block the legacy agent path.

## Validation record

The current supported development platform (macOS with the Node/Electron
toolchain) passes typecheck, the full Vitest suite, production build, and strict
OpenSpec validation. The smoke path confirms that the renderer bundle builds
and the main-process TypeScript output compiles without loading Laya while its
mode is `off`.

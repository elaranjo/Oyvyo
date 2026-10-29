## Why

The browser's agent, decision routing, model clients and persistence still depend on TypeScript/Node even though the agreed architecture places that core in Rust. The existing `oyvyo-core` NAPI addon is only a partial bridge and keeps the core inside Electron's Node process; a separately packaged Rust sidecar gives the agent a stable boundary from the browser UI while preserving Electron/Chromium for browser I/O.

## What Changes

- Add a versioned, typed, local IPC protocol between the Electron browser adapter and a supervised Rust agent/model sidecar; use private pipes or stdio rather than a listening TCP port.
- Move agent orchestration, Laya routing/inference, local Qwen2.5-0.5B reasoning, provider routing, model downloads, memory, action validation and authorization into the Rust process.
- Keep Electron responsible for Chromium lifecycle, tabs, CDP snapshots/events, permission UI, rendering, and dispatching authorized browser actions; it must not own agent state or choose actions.
- Preserve DOM/CDP as the primary grounding path, ShowUI-2B as visual fallback loaded only when the agent panel opens, and Ollama plus configured cloud providers as optional macro-planners.
- Keep the chosen model roles explicit: Qwen2.5-0.5B-Instruct GGUF from `Qwen/Qwen2.5-0.5B-Instruct-GGUF` for local reasoning, the existing ShowUI-2B identity from `localattention/ShowUI-2B-Q4_K_M-GGUF` for visual grounding, and Laya as a permanent browser-core decision service when installed, resident for the browser lifetime independently of the agent panel. Do not substitute Qwen3-VL or another vision/reasoning model silently.
- Let users download, verify, and reinstall local model artifacts from the browser's Settings UI with streaming progress; persist Ollama/provider/model choices per role and pass the exact selected model to inference rather than a fallback.
- Preserve the browser safety/interaction fixes: prevent sensitive-keyword substring false positives such as `pass` matching "Passagens", surface permission decisions and failures instead of silently looping, and execute SPA navigation with one effective CDP action followed by fresh-state verification.
- Migrate legacy `ybytu` settings/model data to `oyvyo` safely, keep Laya active despite legacy `off` values, and clarify that `aiControlEnabled` only controls virtual OS input and does not disable CDP browser actions.
- Package the Rust sidecar and all required native model runtimes for each supported OS/architecture. End users must not install Node.js, Rust, llama.cpp, Ollama, or a model runtime to use the browser's bundled local models.
- Retire NAPI/Node model and persistence dependencies only after parity, migrations, packaged-app checks, and recovery behavior pass; keep Electron's bundled Node runtime as an internal Electron implementation detail.

## Capabilities

### New Capabilities
- `rust-agent-sidecar-runtime`: Sidecar lifecycle, versioned private IPC, health/readiness, event and request contracts, crash recovery, resource limits, and per-platform packaging.

### Modified Capabilities
- `agent-loop-runtime`: The complete agent loop and durable task state run in the Rust sidecar; Electron supplies browser observations and executes authorized commands.
- `main-process`: Electron is limited to browser/UI/OS I/O and the sidecar adapter, with no agent orchestration or model decisions.
- `model-backends`: Local Laya and Qwen inference run through the bundled Rust-side runtime; ShowUI remains a lazy visual fallback; cloud and Ollama remain optional providers.
- `action-execution`: Use DOM/CDP-grounded targets first and accept validated, authorized action envelopes from the sidecar; use ShowUI only when DOM grounding cannot represent the target.
- `page-understanding`: Make DOM/accessibility/CDP the primary page evidence and keep visual evidence as an explicit on-demand fallback with provenance.
- `agent-permissions`: Rust owns risk classification and authorization decisions; Electron displays and returns user consent without independently modifying decisions.
- `main-process`: Electron migrates legacy app settings and provides clear UI/progress/status for sidecar-owned model management without taking over model selection or inference.

## Impact

- **Rust:** `crates/oyvyo-core` becomes a runnable sidecar binary with protocol, orchestration, model adapters, memory, policy, telemetry and shutdown supervision; add platform packaging and native inference dependencies.
- **Electron/TypeScript:** `src/main.ts`, `src/main/*`, `src/core/*`, `src/agents/*`, `src/ai/*`, preload and IPC become a thin browser adapter; remove legacy execution paths and NAPI loading after migration.
- **Distribution:** CI builds and signs the Rust sidecar and native runtimes for each OS/architecture; electron-builder includes these resources and model downloads remain app-managed under the user's Oyvyo model directory, initiated in-app from Settings.
- **Migration:** Preserve settings, provider/model selections, profiles, model files and session memory; migrate `ybytu` app data safely and retain rollback diagnostics until the sidecar is stable.

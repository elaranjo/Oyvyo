# Oyvyo Browser

Electron/Chromium browser with a React interface and a Rust agent sidecar. The agent observes a managed tab, proposes authorized actions and verifies their effect before continuing or concluding a task.

## Development

Use Node.js 24, npm and the Rust toolchain pinned in `rust-toolchain.toml`.

```bash
npm install
npm run dev
```

`predev` builds the development sidecar and UI. The development backend and UI/icon watchers then run together. Native dependencies used by Electron may require rebuilding for its ABI:

```bash
npm run rebuild:native
npm run smoke:native
```

For a production-style local build:

```bash
npm run build
npm start
```

The build compiles the release sidecar, bundles the UI, compiles the production TypeScript dependency graph, builds the preload and generates icons. Native distribution scripts are `npm run dist:mac`, `npm run dist:win` and `npm run dist:linux`; each has host/architecture, runtime staging and signing requirements. See [vision runtime packaging](docs/packaging-vision-runtime.md).

## Agent architecture

```text
Chat IPC → main/chat.ts → browser_task_runtime.ts ↔ Rust sidecar
                               ↓                        ↓
                      observation / browser I/O    state, planning,
                               ↓                   permissions, memory
                      command_executor.ts
                               ↓
                      ActionAgent → CDP
```

- `src/agents/task_contracts.ts` contains shared stateless result/progress contracts.
- `src/agents/command_executor.ts` performs browser operations and operational checks. A dispatched command or changed URL does not prove task completion; the runtime separately assesses effects and the original requested delivery.
- DOM, accessibility and CDP layout are primary evidence. Current observation-bound target IDs ground actions; ShowUI is used on demand when structure is insufficient.
- Electron attaches to managed tabs through `webContents.debugger`; ordinary app operation does not require an external Chromium debugging port.
- Human activity invalidates old decisions and triggers reconciliation before resumption. Mutations are serialized; only independent read-only probes may execute concurrently.

The retired TypeScript agent loop, checklist, Node model clients and WebSocket action bridge are removed. There is no legacy-runtime flag. Old `OYVYO_ENABLE_LOCAL_WS`, `OYVYO_WS_PORT` and `OYVYO_REMOTE_WS` settings no longer open an action server or connect to a remote executor. Use chat IPC and configured provider APIs.

## Models and memory

Local reasoning uses Qwen2.5-0.5B; ShowUI-2B provides visual grounding. Model artifacts are verified against pinned metadata and managed through the application. Required native inference runtimes are staged for distribution.

Laya is a separate Rust/ONNX decision service, permanent during the browser lifetime when installed and independent of the agent panel. `HeuristicIntentRouter` is a lightweight keyword classifier and does not perform Laya inference. See [Laya lifecycle and limits](docs/laya-decision-model.md).

Configured Ollama, Anthropic and Gemini APIs are accessed by Rust provider adapters. Browser history still uses `better-sqlite3`; agent experiences are persisted by Rust only after verified completion. The project does not provide a vector database or Qdrant semantic-memory integration.

## Verification

```bash
npm run typecheck
npm run lint
npm test
cargo test -p oyvyo-core -p oyvyo-agent-sidecar --locked
npm run smoke:browser
```

The browser smoke uses an isolated local fixture and real Electron/CDP/Rust execution. Its deterministic provider fixtures validate integration, not model quality; optional model-dependent stages require installed artifacts. Synthetic ranking/gating tests do not establish real inference latency or end-to-end performance.

[Consolidation scope and evidence](openspec/changes/consolidate-agent-architecture/implementation-report.md) records retained consumers, removals and validation. [Browser lifecycle recovery](docs/browser-lifecycle-recovery-runbook.md) and [security architecture](docs/security_architecture.md) cover the browser foundations.

## OS input

RobotJS can produce real OS input and remains subject to explicit user consent. Disabling OS input does not disable authorized CDP browser actions. Native HID drivers (`uinput`, `IOHIDFamily`, `ViGEm`) are not implemented and require separate review before integration.

## Security

See [SECURITY.md](SECURITY.md) for the selected private reporting channel and the setting maintainers must enable and verify before inviting external security reports.

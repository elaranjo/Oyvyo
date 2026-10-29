# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Oyvyo (package name `oyvyo`, repo dir `Oyvyo-Browser`) — an Electron-based browser shell that lets AI agents observe and act on web content. UI is React; authoritative agent state, planning and permissions belong to a Rust sidecar. Electron adapts browser I/O over CDP.

`AIControl` (`src/ai/ai_control_mode.ts`) uses **robotjs** for real system input (mouse/teclado a nível de SO) via `require('robotjs')`, activated only after explicit user consent (the "Enable AI Control" toggle + modal confirmation, persisted in settings as `aiControlConsentAt`). Native drivers `uinput`/`IOHIDFamily`/`ViGEm` remain **not implemented** — do not wire them up without an explicit, separate security review.

## Commands

```bash
npm install
npm run build:ui      # copy HTML + esbuild-bundle the React UI into dist/ui/bundle.js
npm run build          # clean, build:ui, tsc compile, generate icons
npm run dev            # concurrently: tsc --watch + electron ., esbuild --watch (UI), icon watcher
npm start               # run compiled dist/main.js via Electron (production-style)
npm run typecheck       # tsc --noEmit
npm run lint            # eslint src/**/*.{ts,tsx}
npm run test            # vitest run
```

Run a single test file: `npx vitest run src/tests/browser_agent.test.ts`
Run tests matching a name: `npx vitest run -t "pattern"`

`npm run build` compiles the Rust sidecar, bundles the UI, compiles the production TypeScript graph and builds the preload. Native package scripts are `dist:mac`, `dist:win` and `dist:linux`; each enforces its host/architecture and release requirements.

### Browser control prerequisite

Production automation attaches directly to a managed tab through `webContents.debugger` and `WebContentsDebuggerAdapter`. Do not open a TCP debugging port for ordinary app operation. External Chromium/CDP is retained for explicit harnesses and diagnostics.

## Architecture

### Process split (Electron)

- `package.json` points to `dist/main.js`; `src/electron-main.ts` also imports `./main`.
- `src/main.ts` — the real bootstrap: creates the `BrowserWindow`, manages a `Map<tabId, BrowserTab>` of Electron `BrowserView`s (the app is a multi-tab browser, not single-webview), wires all `ipcMain` handlers, owns the settings cache, and drives the chat/assistant pipeline (`handleChatInput`). This file is large and does a lot — when editing, search for the specific `ipcMain.handle(...)` or feature area rather than reading top to bottom.
- `src/preload.ts` — contextBridge surface (`window.electronBrowser`) exposed to the renderer; every IPC channel used by the UI must have a matching handler in `main.ts` and a matching invoke in `preload.ts`.
- `src/ui/*` — React renderer (esbuild-bundled standalone, not webpack/vite). `index.tsx` mounts `App.tsx`, which composes `TabBar`, `BookmarkBar`, `NativeBrowserView`, `ChatPanel`, `SettingsPanel`.

### Agent / browser-control layers

- `src/main/chat.ts` accepts chat IPC and calls `src/core/browser_task_runtime.ts`.
- The task adapter observes the scoped tab, requests plans/effect/completion assessments and submits correlated results to Rust. Rust owns task state, action validation, recovery eligibility and permissions.
- `src/agents/task_contracts.ts` contains stateless UI/executor contracts; `src/agents/command_executor.ts` performs browser I/O and operational checks. Operational dispatch is not proof of task completion.
- `ActionAgent` and `ActionQueue` execute and serialize already authorized commands. No local/remote WebSocket action bridge exists.
- `BrowserManager` uses the direct Electron debugger adapter for managed tabs and retains external CDP support for explicit harnesses.

### Page observation and models

DOM, accessibility and CDP layout are primary. `VisualPerceptionLayer` generates current observation-bound target IDs; ShowUI-2B grounds a screenshot only when necessary. Never reuse stale target IDs or coordinates.

`EmbeddedModels` is an Electron-facing adapter for sidecar-managed Qwen2.5-0.5B and ShowUI. Laya/ONNX runs in Rust, remains resident for the browser lifetime when installed, and is independent of the agent panel. `HeuristicIntentRouter` is a separate keyword-based router, not Laya inference.

Ollama, Anthropic and Gemini adapters live in `crates/oyvyo-agent-sidecar/src/providers.rs`. The retired Node model clients, TypeScript orchestration/checklist and semantic/Qdrant cache are removed. `better-sqlite3` remains necessary for browser history; agent experiences are persisted and verified in Rust.

### Compatibility

`OYVYO_ENABLE_LOCAL_WS`, `OYVYO_WS_PORT` and `OYVYO_REMOTE_WS` no longer activate a bridge. Use chat IPC and configured provider APIs. There is no legacy runtime environment switch. Roll back an application build as a unit rather than enabling an alternate executor.

### i18n

`src/i18n/i18n.ts` exports `t(key, params?, lang?)` — a flat key-lookup translator (not a framework), supporting `en` and `pt-BR`. Nearly every user-facing string in `main.ts` and the UI goes through it; settings carry the current `language`. `src/ui/i18n.tsx` is the React-side counterpart/context for the same translations.

### Logging / consent

Session logs (`appendSessionLog`) are written under `/logs` (`session-*.json`) at runtime — created lazily via `ensureLogDirectory()` in `main.ts`. OS-input consent is carried by the validated settings/IPC path; the removed WebSocket consent recorder is not an active logging path. These are intentionally excluded from richer telemetry; don't add sensitive DOM capture to them without reconsidering that design choice.

## TypeScript config notes

- `tsconfig.json` targets `CommonJS`/ES2022, strict mode on, path aliases `@core/*`, `@agents/*`, `@ai/*`, `@ui/*` (baseUrl `.`).
- `tsconfig.electron.json` extends it with `ESNext` modules for `ts-node` dev usage (`electron.js` registers `ts-node` at runtime for the unbundled dev path — note this differs from the `dev` npm script, which uses `tsc --watch` + compiled output instead).
- Two dev launch mechanisms coexist: `electron.js` (ts-node, on-the-fly) and `electron-start.js` (spawns Electron against pre-built `dist/main.js`). Check which one an npm script actually points to before assuming behavior.

## Design System & UI Guidelines

- **Style & Language**: Arc-inspired Glassmorphism with deep backdrop blur (`backdrop-filter: blur(28px)`), translucent surfaces (`--surface: rgba(255, 255, 255, 0.74)`), airy glass borders (`--border: rgba(255, 255, 255, 0.64)`), and luminous cyan-blue accents (`--accent: #4f8cff`).
- **Official Agent**: The in-app autonomous agent is named **Oyvyo** (or **Agente Oyvyo**). Do NOT name or refer to it as "Laya".
- **3-Column Resizable Layout**:
  - Left Arc Sidebar (`.sidebar`, `200-450px`, resizable via mouse drag on `.resize-handle`, collapsible with `Cmd+S`).
  - Center Floating Browser Canvas (`.browser-canvas`, elevated glass frame, `.browser-navbar` with Omnibox).
  - Right Oyvyo Copilot Panel (`.agent-sidebar`, `280-600px`, resizable via mouse drag on `.resize-handle`, Decision Gate cards, Task Queue, Thought Stream).
- **Guidelines Reference**: Refer to `DESIGN.md` and `DESIGN_SYSTEM_HIERARCHY.md` before making any frontend modifications.


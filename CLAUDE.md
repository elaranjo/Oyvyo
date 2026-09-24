# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Ybytu (package name `ybytu`, repo dir `Aether-Browser`) — an Electron-based browser shell that lets AI agents observe and act on web content. UI is React, agent orchestration is TypeScript, browser control goes over Chrome DevTools Protocol (CDP).

`AIControl` (`src/ai/ai_control_mode.ts`) uses **robotjs** for real system input (mouse/teclado a nível de SO) via `require('robotjs')`, activated only after explicit user consent (the "Enable AI Control" toggle + modal confirmation, recorded in `/logs/consent-*.json`). Native drivers `uinput`/`IOHIDFamily`/`ViGEm` remain **not implemented** — do not wire them up without an explicit, separate security review.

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

There is no separate electron packaging step configured; `npm start` just launches `dist/main.js` with the `electron` binary.

### Browser control prerequisite

Agent/browser features need a CDP target to attach to. Either:
- Launch system Chromium/Chrome yourself with `--remote-debugging-port=9222 --user-data-dir=<tmp>`, or
- Rely on the Electron app's own `BrowserView` — `electron-main.ts`/`main.ts` also opens remote debugging on port `9336` via `app.commandLine.appendSwitch('remote-debugging-port', '9336')`.

`BrowserManager` (`src/core/browser_manager.ts`) defaults to host `localhost:9222` and retries connecting; `main.ts` constructs it with port `9336` to match the in-app switch.

## Architecture

### Process split (Electron)

- `src/electron-main.ts` — actual Electron entrypoint, just imports `./main`.
- `src/main.ts` — the real bootstrap: creates the `BrowserWindow`, manages a `Map<tabId, BrowserTab>` of Electron `BrowserView`s (the app is a multi-tab browser, not single-webview), wires all `ipcMain` handlers, owns the settings cache, and drives the chat/assistant pipeline (`handleChatInput`). This file is large and does a lot — when editing, search for the specific `ipcMain.handle(...)` or feature area rather than reading top to bottom.
- `src/preload.ts` — contextBridge surface (`window.electronBrowser`) exposed to the renderer; every IPC channel used by the UI must have a matching handler in `main.ts` and a matching invoke in `preload.ts`.
- `src/ui/*` — React renderer (esbuild-bundled standalone, not webpack/vite). `index.tsx` mounts `App.tsx`, which composes `TabBar`, `BookmarkBar`, `NativeBrowserView`, `ChatPanel`, `SettingsPanel`.

### Agent / browser-control layers

Two parallel ways to drive the page exist and are both live:

1. **CDP path** (`src/core/browser_manager.ts`): thin wrapper around `chrome-remote-interface`. Owns the single `Client`, reconnect/retry logic, and `evaluate()` for running JS in the page. Almost everything else depends on this.
2. **Action execution** (`src/agents/action_agent.ts` + `src/agents/action_queue.ts`): `ActionAgent` executes typed `ActionCommand`s (`click`, `move`, `scroll`, `type`, `replaceText`, `navigate`, `goBack`, `toggleMode`, etc.) against `HumanInteraction`/`AIControl`, publishing status via a `statusPublisher` callback. `ActionQueue` sequences/serializes these.
3. **Higher-level browser actions** (`src/agents/browser_agent.ts`): a different, higher-level `BrowserAction` vocabulary (`goto`, `waitFor`, `click` by selector, `type`, `scroll`, `pause`) used by the `agent-browser-run` IPC handler and `preload.ts`'s `runBrowserActions` — distinct from `ActionAgent`'s command set. Don't conflate the two action types.

### Visual perception (Set-of-Marks)

`src/ai/visual_perception.ts` (`VisualPerceptionLayer`) injects numbered visual markers over interactive DOM elements ("Set-of-Marks" grounding) so a vision/LLM model can refer to elements by ID rather than CSS selector. This is the current element-targeting strategy — selector-based `ResultSelector` clicking was removed in favor of it (see git history). `ActionCommand` has a `clickId`-style flow that consumes these marks; page analysis in `handleChatInput` (`main.ts`) includes marked-element IDs in the LLM prompt context.

### Model backends

Two swappable model backends, chosen per-request in `main.ts` via `settingsCache.useEmbeddedModels`:
- `src/ai/ollama_client.ts` — talks to a local/remote Ollama server (`http://localhost:11434` by default, or `YBYTU_REMOTE_WS`/remote endpoints).
- `src/ai/embedded_models.ts` — in-process models (web-llm) requiring no external server.
- `src/ai/local_models.ts` (`LocalModels`) — page analysis / perception glue used regardless of backend (calls into `VisualPerceptionLayer` and the active model client).

`src/ai/assistant_response.ts` builds the system prompt (`buildSystemPrompt`) and runs the full assistant turn (`runAssistantInteraction`), parsing the model's reply into a plan of `ActionCommand`s plus execution summaries — this is the bridge between "LLM text" and "things `ActionAgent` executes."

### WebSocket bridge

`src/ai/websocket_bridge.ts` (`WebSocketBridge`) is a dual-mode WS: server for UI/local clients and client for a remote model backend (`YBYTU_REMOTE_WS`, port `YBYTU_WS_PORT`/9424 default). Message types: `chat`, `action`, `status`, `settings`. Chat/settings/status handlers registered in `main.ts`'s `bootstrap()`.

### i18n

`src/i18n/i18n.ts` exports `t(key, params?, lang?)` — a flat key-lookup translator (not a framework), supporting `en` and `pt-BR`. Nearly every user-facing string in `main.ts` and the UI goes through it; settings carry the current `language`. `src/ui/i18n.tsx` is the React-side counterpart/context for the same translations.

### Logging / consent

Session logs (`appendSessionLog`) and AI-control consent records (`recordConsent`) are written under `/logs` (`session-*.json`, `consent-*.json`) at runtime — created lazily via `ensureLogDirectory()` in `main.ts`. These are intentionally excluded from richer telemetry; don't add sensitive DOM capture to them without reconsidering that design choice.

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


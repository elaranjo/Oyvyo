# Oyvyo Scaffold

Oyvyo is an experimental scaffold that wraps Chromium (via CEF or an Electron fallback) to let AI agents observe and act on web content. The current codebase focuses on providing the infrastructure required to plug local/remote language models (e.g. Ollama Cloud) into an environment with:

- A sidebar UI with chat and settings panels powered by React.
- An agent layer (controller/action/perception/planning) ready to consume instructions from models or human operators.
- A Chrome DevTools Protocol bridge for DOM-level “human” interaction.
- Real system input via `robotjs` (mouse/keyboard at the OS level) for AI control, enabled only after explicit user consent.

> **Important:** Real system input via `robotjs` is **active** but only after explicit user consent (the "Enable AI Control" toggle + modal confirmation, recorded in `/logs/consent-*.json`). Native HID drivers (`uinput`/`IOHIDFamily`/`ViGEm`) remain **not implemented**; wiring them up requires explicit, separate offline review.

## Project Layout

```
/src
  ├── ai/               // human interaction, AI control mode, websocket bridge
  ├── agents/           // ActionAgent orchestration
  ├── core/             // BrowserManager (CDP wrapper)
  ├── examples/         // example loops / experiments
  ├── ui/               // React UI source
  ├── scripts/          // build utilities (e.g. copy UI assets)
  └── tests/            // vitest test suites
```

Session logs and explicit consent acknowledgements are written under `/logs` when the app runs (`session-*.json` and `consent-*.json`).

## Quick Start

```bash
npm install
npm run build
npm run dev
```

## Using the Browser with CDP

Oyvyo uses Chrome DevTools Protocol (CDP) for full browser control. To use the browser feature:

### 1. Launch Chrome with Remote Debugging

**macOS:**

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --remote-debugging-port=9222 --user-data-dir=/tmp/chrome-debug
```

**Linux:**

```bash
chromium --remote-debugging-port=9222 --user-data-dir=/tmp/chrome-debug
```

**Windows:**

```bash
"C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir=C:\temp\chrome-debug
```

### 2. Start Oyvyo

```bash
npm run dev
```

### 3. Use the Browser

- Click on the **🌐 Browser** tab
- If Chrome CDP is connected, you'll see a green 🟢 indicator
- Enter any URL or search term in the address bar
- The browser will display screenshots of the page via CDP
- Use navigation buttons (←, →, ↻) to navigate

> **Note:** If CDP is not connected, you'll see instructions in the browser tab. The AI Assistant and Settings will still work without CDP.

## Setup

```bash
npm install
npm run build:ui
npm run dev    # starts Electron fallback + WebSocket bridge
```

The dev script runs two concurrent tasks:

1. `ts-node src/main.ts` boots the Electron window, WebSocket server (`ws://localhost:9424` by default) and agent layer.
2. `esbuild` watches the React UI and rebuilds `dist/ui/bundle.js`.

For a production-style build:

```bash
npm run build
npm start   # launches dist/main.js (Electron fallback); ensure Chromium CDP is running
```

### Available npm scripts

| Script        | Description                                             |
| ------------- | ------------------------------------------------------- |
| `npm run dev` | Run backend (ts-node) + watch/build React bundle.       |
| `npm run build` | Clean, bundle the UI, and compile TypeScript.        |
| `npm start`   | Execute the compiled Electron bootstrap (`dist/main.js`). |
| `npm run lint`| ESLint with TypeScript + Prettier rules.                |
| `npm run test`| Execute Vitest suites.                                  |
| `npm run build:ui` | Copy HTML and bundle the React UI with esbuild.    |

## React UI

The control panel exposes:

- **Chat Panel** – send prompts to the controller agent, stream status updates, display chat history.

### Agent loop rollout

#### Troubleshooting: loop interrompido após repetir um passo

Quando o agente exibe “não conseguiu avançar para o próximo passo”, verifique primeiro os eventos `step-completed`, `step-repeated` e `next-step-requested` no log da sessão. Isso indica falha de progressão ou de evidência, não necessariamente falha do navegador.

- Erros `trust_store_mac`, `Autofill.enable` e `Diretório de ícones não encontrado` são avisos de infraestrutura do Chromium/build e não explicam, por si só, a repetição do passo.
- Se o `type`/submit aparece como executado, mas o passo não é confirmado, confira se URL, conteúdo ou DOM mudaram e se os marks foram renovados antes do `clickId` seguinte.
- IDs visuais antigos devem ser rejeitados; reinicie a observação antes de tentar o terceiro resultado.

The agent loop uses visual Set-of-Marks targeting, structured command results, bounded retries/rounds, optional model streaming, and explicit confirmation for mutating actions. Read-only CDP probes may run concurrently up to the configured limit; browser mutations remain serialized. If confirmation expires or the context cannot be compacted, the interaction fails explicitly and does not continue with an unverified action.

The compatibility path can be controlled with `OYVYO_AGENT_RUNTIME_LEGACY=true` during rollout. The default path is the guarded runtime; rollback consists of restarting with the compatibility flag and preserving the existing session log.
- **Settings Panel** – configure Ollama endpoint and model names per agent, toggle DOM-level “human interaction”, and (with explicit confirmation) enable the AI control mode (real system input via `robotjs`).

When the “Enable AI Control” switch is turned on, the UI:

1. Requests explicit confirmation via a modal dialog.
2. Stores the consent timestamp in `localStorage`.
3. Notifies the backend through the WebSocket bridge (which then records the event under `/logs/consent-*.json`).

## Ollama / Model Integration

The scaffold does not yet ship with an Ollama client, but the controller agent is ready to consume responses that look like:

```json
{
  "model": "llama3.1",
  "messages": [
    { "role": "system", "content": "You are the Oyvyo controller..." },
    { "role": "user", "content": "Scroll down to the login form" }
  ]
}
```

The default settings page provides placeholders for controller, perception, action and planning models so you can wire each agent to a different model if needed.

## Security & Safety Notes

- Real system input (`robotjs`) lets `AIControl` move the mouse and type at the OS level, outside the browser. It is enabled only after explicit user consent (toggle + modal confirmation, logged under `/logs/consent-*.json`) and defaults to `USER` mode. Never rely on it without consent.
- The native HID drivers are **not** implemented — `uinput` (Linux), `IOHIDFamily` (macOS) and `ViGEm` (Windows) each require a separate, offline security review before wiring up:
  - Linux: `uinput`
  - macOS: `IOHIDFamily`
  - Windows: `ViGEm`
- Never ship kernel extensions or unsigned HID drivers without a security review.
- Keep the WebSocket bridge on a trusted network and protect any remote Ollama endpoints with authentication.
- Session logs intentionally avoid storing sensitive DOM data—extend responsibly if you need richer telemetry.

## Testing

```bash
npm run lint
npm run test
```

The current Vitest suites cover:

- `ActionAgent.parseIntent` heuristics.
- WebSocket dispatching for chat and structured commands.

Extend these tests as you add controller/planning orchestration or more complex DOM behaviours.

## Examples

Run the example script to exercise the CDP interaction primitives (requires a live Chromium target):

```bash
node -r ts-node/register src/examples/example_loop.ts
```

This connects to CDP, moves the mouse, performs a click, types sample text and broadcasts a status message through the WebSocket bridge.

## Next Steps / TODOs

- Wire up native HID integrations (`uinput`/`IOHIDFamily`/`ViGEm`) offline, with explicit security review, to replace the `robotjs`-based system input.
- Integrate OCR / vision models for semantic DOM targeting.
- Add perception feedback loops and planning agent orchestration.
- Replace the Electron fallback with a native CEF harness when available.

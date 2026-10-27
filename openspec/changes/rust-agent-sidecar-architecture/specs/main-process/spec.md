## ADDED Requirements

### Requirement: Electron is the browser I/O adapter
The Electron main process SHALL own Chromium/Electron lifecycle, tab selection, CDP connectivity, page observation capture, user-facing consent dialogs, and dispatch of sidecar-authorized actions. Agent planning, task state, model selection, retry policy, and memory decisions SHALL remain in the Rust sidecar.

#### Scenario: Sidecar requests a page observation
- **WHEN** the sidecar requests context for a task and tab
- **THEN** Electron captures a fresh snapshot from that active Chromium target and returns it with tab identity and observation generation

#### Scenario: Sidecar requests browser action
- **WHEN** Electron receives an authorized action envelope from the sidecar
- **THEN** it verifies the active tab and observation generation, dispatches only the supported browser I/O command, and returns the actual result

#### Scenario: Electron UI re-render or delayed IPC
- **WHEN** the renderer re-renders, is delayed, or is temporarily unavailable
- **THEN** task ownership and action decisions remain in the sidecar and the browser main process does not reconstruct task state from UI state

#### Scenario: User denies required consent
- **WHEN** the sidecar requests an action that requires user approval and the user denies or the approval expires
- **THEN** Electron returns the denial result and dispatches no browser action

### Requirement: Migrate legacy app settings and clarify browser control
Electron SHALL migrate existing `ybytu` settings and model data into the `oyvyo` application data location without discarding saved provider/model selections. The settings UI and logs SHALL distinguish optional virtual OS input control from browser-page automation through CDP.

#### Scenario: Legacy application data exists
- **WHEN** Oyvyo starts and finds settings or model files in the legacy `ybytu` application directory
- **THEN** it migrates or imports them safely into the `oyvyo` directory, preserving provider/model choices and a recoverable backup

#### Scenario: Virtual input disabled
- **WHEN** `aiControlEnabled` is false
- **THEN** only RobotJS/virtual OS input is disabled; CDP browser actions remain available and status text does not claim that browser agent control is disabled

#### Scenario: Existing Ollama selection loaded
- **WHEN** persisted settings specify an Ollama provider and model for a role
- **THEN** startup preserves and applies that exact selection rather than replacing it with a default model

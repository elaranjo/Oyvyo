## Purpose

Define the packaged Rust agent/model process and its private, versioned contract with the Electron browser adapter, including lifecycle, failure handling, resource ownership, and distribution requirements.

## ADDED Requirements

### Requirement: Standalone sidecar with no user-installed toolchain
The application SHALL distribute a Rust sidecar executable for every supported OS/architecture. The sidecar and its required native inference runtimes SHALL be included in the Oyvyo installer; end users SHALL NOT need to install Node.js, Rust, Cargo, llama.cpp, or another model runtime to use bundled local models.

#### Scenario: Start from a packaged browser
- **WHEN** a user launches an installed Oyvyo build
- **THEN** Electron starts the matching bundled Rust sidecar without searching PATH or requiring a separately installed runtime

#### Scenario: Unsupported or incomplete package
- **WHEN** a package lacks the sidecar or a required native runtime for its target
- **THEN** packaging fails or the app reports a clear startup error; it does not silently use an unrelated system installation

### Requirement: Versioned private IPC protocol
Electron and the sidecar SHALL communicate through a versioned, typed, bidirectional local protocol over the child process standard streams or private OS pipes. The protocol SHALL include request IDs, event sequence IDs, explicit error envelopes, schema validation, bounded message sizes, and a startup handshake. This agent IPC SHALL NOT open a listening TCP port. A sidecar-supervised llama.cpp model worker MAY bind to loopback on an ephemeral port with a private per-process key; it SHALL NOT bind to a network interface or be reachable from renderer code.

#### Scenario: Compatible handshake
- **WHEN** Electron starts the sidecar
- **THEN** the sidecar reports its protocol version, build version, readiness state, and supported capabilities before accepting agent work

#### Scenario: Incompatible protocol
- **WHEN** Electron and sidecar protocol versions are incompatible
- **THEN** the browser keeps operating without agent execution and surfaces an actionable compatibility error

#### Scenario: Invalid or oversized message
- **WHEN** either process receives a malformed, unknown, or oversized message
- **THEN** it rejects that message with a typed error and keeps unrelated browser operation available

### Requirement: Browser startup is independent of sidecar readiness
The Electron browser SHALL finish opening and remain usable while the sidecar starts, downloads or verifies Laya assets, initializes inference runtimes, or loads model weights. Readiness and progress SHALL be observable independently from browser readiness.

#### Scenario: Slow model initialization
- **WHEN** sidecar startup or Laya initialization is delayed by disk, CPU, or network activity
- **THEN** the browser window and tabs become usable without waiting for model readiness

#### Scenario: Sidecar not ready for an agent task
- **WHEN** an agent task is requested before the required sidecar capability is ready
- **THEN** the browser reports the relevant loading state and does not report a task as started or completed falsely

### Requirement: Supervised sidecar lifecycle and safe recovery
Electron SHALL supervise sidecar process health, perform graceful shutdown, and report unexpected exits. The sidecar SHALL persist recoverable task state before acknowledging durable progress. After a crash, the system SHALL NOT replay a non-idempotent browser action automatically; it SHALL obtain a fresh observation and require an explicit safe-resume decision when the action outcome is uncertain.

#### Scenario: Graceful browser shutdown
- **WHEN** the user quits Oyvyo
- **THEN** Electron sends a shutdown request, allows the sidecar to close model sessions and databases, and terminates it within a bounded timeout

#### Scenario: Sidecar crash during an action
- **WHEN** the sidecar exits while a browser action is in flight
- **THEN** Electron stops dispatching new actions, reports the task as interrupted, and does not replay the uncertain action automatically

#### Scenario: Recoverable task after restart
- **WHEN** the user chooses to resume an interrupted task
- **THEN** the sidecar restores persisted task state, requests a fresh page snapshot, reconciles the last action outcome, and continues only after safe reconciliation

### Requirement: Resource ownership and model lifecycle
The sidecar SHALL own local model loading, inference queues, model downloads, integrity checks, and progress events. Laya SHALL be prepared as a permanent browser-core service without blocking browser startup; ShowUI-2B SHALL remain unloaded until the agent panel is opened and SHALL be released when the panel lifecycle and memory policy permit. Inference worker counts and concurrent model loads SHALL be bounded by configured resource limits.

#### Scenario: Laya background warmup
- **WHEN** Oyvyo starts
- **THEN** the sidecar begins Laya verification, download if needed, and initialization asynchronously while the browser remains usable

#### Scenario: Laya permanent core service
- **WHEN** Oyvyo is running, whether or not the agent panel is open
- **THEN** Laya remains active and available as the browser-core decision gate, requires no user model/provider setup, and cannot be disabled by a legacy `off` setting

#### Scenario: Visual panel closed
- **WHEN** the agent panel is closed and no visual grounding task is active
- **THEN** ShowUI weights are not loaded in memory and no visual inference process is running

#### Scenario: Model download progress
- **WHEN** the sidecar downloads a model or verifies its artifacts
- **THEN** it emits ordered progress and terminal status events that Electron can display, and it streams data to temporary files rather than buffering entire model artifacts in memory

#### Scenario: Resource pressure
- **WHEN** concurrent inference or model loading would exceed the configured resource budget
- **THEN** the sidecar serializes or defers the work and reports its state without blocking Chromium interaction

### Requirement: Model and browser-data privacy boundary
Electron SHALL send the sidecar only the current task, current-page observation, user consent result, and browser I/O result needed for that decision. The sidecar SHALL NOT receive arbitrary browser profile paths or unrestricted filesystem access through protocol messages. Model downloads and sidecar state SHALL remain under Oyvyo-managed application data directories.

#### Scenario: Page observation request
- **WHEN** the sidecar needs page context to decide an action
- **THEN** Electron sends a bounded, current-tab snapshot with provenance and freshness metadata

#### Scenario: Untrusted path in protocol
- **WHEN** a protocol message contains an arbitrary path or path traversal attempt
- **THEN** the sidecar rejects it and only accesses explicitly configured Oyvyo data locations

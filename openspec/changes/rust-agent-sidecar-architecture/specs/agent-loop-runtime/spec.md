## ADDED Requirements

### Requirement: Agent orchestration runs in the Rust sidecar
The complete task lifecycle, planning loop, decision routing, action queue, retry policy, evidence reconciliation, and completion decision SHALL be owned by the Rust sidecar. Electron SHALL provide fresh browser observations and execute authorized browser I/O, but SHALL NOT independently choose, reorder, retry, or mark agent actions successful.

#### Scenario: Start an agent task
- **WHEN** a user submits an agent request
- **THEN** Electron sends a typed task request and current browser context to the sidecar, which creates and owns the task state

#### Scenario: Execute an action
- **WHEN** the sidecar produces a validated and authorized action
- **THEN** Electron dispatches that action to the matching active Chromium tab and returns the observed execution result to the same task

#### Scenario: Reconcile after each mutation
- **WHEN** a browser action may have changed page state
- **THEN** Electron obtains a fresh snapshot and the sidecar decides whether the action succeeded, needs recovery, or remains inconclusive before taking another action

#### Scenario: Provider or sidecar failure
- **WHEN** model inference, IPC, or browser I/O fails
- **THEN** the sidecar records an explicit failure or fallback state and the UI never reports false success

### Requirement: Agent events are ordered and recoverable
The sidecar SHALL emit typed, ordered task events with stable task and event IDs. Electron SHALL relay those events to the UI without changing the underlying state transition. On reconnect, the sidecar SHALL report the last durable event sequence so Electron can detect gaps.

#### Scenario: Normal event stream
- **WHEN** a task advances through planning, permission, action, observation, and completion
- **THEN** the UI receives events in sidecar sequence order with the corresponding task ID

#### Scenario: Event gap after process reconnect
- **WHEN** Electron detects a missing event sequence after sidecar restart or stream interruption
- **THEN** it requests task status and replays available durable events before presenting the current state

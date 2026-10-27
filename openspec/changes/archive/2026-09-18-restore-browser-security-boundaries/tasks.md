## 1. Secure Configuration Foundation

- [x] 1.1 Inventory every `BrowserWindow`, `BrowserView`, popup, session, certificate handler, Chromium switch, remote-debugging bootstrap, internal-page surface and local socket call site; record the migration mapping and verify repository search accounts for every security-sensitive creation path.
- [x] 1.2 Create a single secure web-content configuration factory with protected sandbox, context-isolation, Node-integration and `webSecurity` invariants; verify unit tests reject attempts by callers to override protected keys.
- [x] 1.3 Add the non-packaged, explicit insecure-development opt-in with a visible warning and production hard-stop; verify tests cover default development, explicit development opt-in and packaged-build rejection.
- [x] 1.4 Migrate all windows, tabs and popup creation paths to the secure factory; verify an integration test confirms identical effective protections for each surface.

## 2. TLS and Navigation Failure Handling

- [x] 2.1 Remove global certificate-error bypasses and permissive certificate callbacks after Group 1 is complete; verify repository search and a startup configuration test find no production path that approves all certificates.
- [x] 2.2 Register the privileged internal scheme and closed route registry before Electron readiness, including route traversal rejection; verify known-route, unknown-route, late-registration and traversal tests fail or succeed exactly as specified.
- [x] 2.3 Implement declarative CSP, external-navigation policy and per-page preload allowlist in the registry; verify tests block inline/remote script, arbitrary preload selection and IPC from an unregistered internal sender.
- [x] 2.4 Add the certificate-failure surface through the internal-page registry, displaying the affected host and safe back/retry actions without loading rejected remote content; verify a controlled invalid-certificate test reaches the registered error page while a valid certificate loads normally.
- [x] 2.5 Publish the registration contract consumed by new-tab and reader-mode changes and add conformance fixtures for both page types; verify neither consumer requires a parallel scheme, router or general preload.
- [x] 2.6 Sanitize TLS diagnostics so they contain error category and host but no credentials or page content; verify logger tests snapshot the allowed fields and reject sensitive URL components.

## 3. Privileged Preload and IPC Boundary

- [x] 3.1 Define typed request, response, stream, cancellation and terminal-event contracts for chat and agent control; verify contract tests reject malformed, oversized and unknown messages.
- [x] 3.2 Move privileged preload behavior behind narrowly named `contextBridge` methods and validate sender, payload and lifecycle in main-process handlers; verify a remote page cannot access Node, Electron or arbitrary IPC channels in an integration test.
- [x] 3.3 Implement stream ownership and cleanup by window/request ID, including navigation, cancellation and close; verify tests produce exactly one terminal event and leave no active stream after each lifecycle case.
- [x] 3.4 Migrate all renderer chat and agent consumers from the internal WebSocket protocol to the IPC contracts; verify existing chat streaming, cancellation and agent-control integration tests pass over IPC.
- [x] 3.5 Remove the production WebSocket server and port 9424 bootstrap only after 3.4 passes; verify a packaged-mode smoke test opens no internal chat TCP listener and core chat remains functional.

## 4. WebContents Debugger Ownership

- [x] 4.1 Replace remote-debugging-port bootstrap and endpoint discovery with a main-process `webContents.debugger` adapter; verify repository search and startup tests find no HTTP/WebSocket CDP listener in normal runtime.
- [x] 4.2 Attach only to the selected managed target and serialize ownership across tab/profile switches; verify tests reject commands for stale, closed, foreign-profile and unattached targets.
- [x] 4.3 Handle debugger attach conflicts, detach events, target close and process shutdown fail-closed; verify forced conflict and teardown tests leave no active adapter session or accepted command.
- [x] 4.4 Reconnect `BrowserManager`/agent automation through the adapter without exposing debugger handles to renderer or page content; verify end-to-end agent navigation succeeds and an untrusted renderer cannot issue CDP commands.

## 5. Security Regression Gate

- [x] 5.1 Add negative integration fixtures for cross-origin storage isolation, Node/Electron access, popup inheritance, arbitrary IPC, invalid TLS, internal-route traversal/CSP and unauthorized debugger control; verify the dedicated security suite passes with every attack denied.
- [x] 5.2 Run the full unit, integration, packaging and agent smoke suites after Groups 1–4; verify all commands pass and no test requires reintroducing a global security bypass.
- [x] 5.3 Document the secure defaults, development-only exception and rollback rule; verify packaged configuration inspection and documentation review both confirm production cannot activate the exception.

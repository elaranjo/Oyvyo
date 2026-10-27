# Password Manager Threat Model v1

## Scope and Trust Boundaries

- Secrets enter through a web content field and may exist transiently in an isolated observer and the trusted main-process fill/save operation.
- The Electron main process, a supported strong `safeStorage` backend, and the profile foundation are trusted for this increment.
- Web pages, frames, chrome renderers, preload consumers, IPC payloads, logs, exported diagnostics, extensions, and remote services are untrusted for plaintext access.
- A compromised OS account or main process is outside the protection claim.

## Protected Assets

- Password plaintext, protected payloads, origin/account association, never-save policy, fill authorization, and profile membership.

## Required Controls Checklist — PM-TM-1

- [ ] SOP, TLS validation, sandbox/context isolation, and trusted IPC invariants from `restore-browser-security-boundaries` are enabled.
- [ ] Profile and sender ownership are resolved through `establish-browser-profile-foundation`.
- [ ] Electron `safeStorage` is available and the effective backend is explicitly classified as strong in the matrix below.
- [ ] `password-store=basic`, plaintext, unknown, unavailable, and probe-error states fail closed.
- [ ] No preload/IPC operation returns plaintext, ciphertext, reveal, copy, edit-secret, or export capabilities.
- [ ] Exact scheme/host/port, main-frame/frame, document generation, user gesture, and single-use token checks pass before fill.
- [ ] Logs, errors, IPC traces, snapshots, crash fixtures, and UI state pass sentinel-secret scanning.
- [ ] Two-profile isolation, hostile frame/origin, replay, navigation race, backend downgrade, and restart tests pass.
- [ ] Packaged-app tests confirm the same backend classification as development tests.

## Platform and Backend Matrix — PM-TM-1

| Platform/runtime | Effective backend evidence | v1 decision |
|---|---|---|
| macOS | Electron `safeStorage` available with Keychain-backed encryption and packaged probe suite passing | Supported |
| Windows | Electron `safeStorage` available with OS user-bound encryption and packaged probe suite passing | Supported |
| Linux | Electron `safeStorage` reports a strong desktop secret-store backend and packaged probe suite passing | Supported only for explicitly tested backend/version rows added to this matrix |
| Any | `password-store=basic`, plaintext result, forced basic switch, unknown backend, unavailable service, or failed probe | Disabled |

Support is deny-by-default. Adding a concrete Linux desktop/backend/version requires a new row, fixture evidence, and all PM-TM-1 tests; no manual approval can override a failing or absent row.

## Deferred Capabilities

Password reveal, clipboard copy, secret editing, export, import, sync, passkeys, and payment data remain outside v1. Adding any requires a new threat-model version and new normative specs.

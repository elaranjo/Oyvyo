## 1. Reproducible Security Gate

- [ ] 1.1 Check in `threat-model.md` PM-TM-1 and parse/validate its checklist and platform matrix in tests; verify unsupported or missing rows fail closed without manual override.
- [ ] 1.2 Implement structured `safeStorage` backend probes and detect forced basic/plaintext/unavailable/unknown/error states; verify fixture coverage for every matrix state.
- [ ] 1.3 Add development and packaged-app matrix tests for each claimed supported row; verify a row cannot be marked supported unless both suites and all PM-TM-1 controls pass.
- [ ] 1.4 Gate the entire feature on security/profile foundation plus matrix result; verify basic/plaintext/unavailable modes create no credential store and expose clear unavailable UI.

## 2. Profile-Scoped Vault

- [ ] 2.1 Register versioned credential metadata/payload/policy stores with the profile foundation; verify two profiles cannot enumerate or substitute records.
- [ ] 2.2 Implement atomic CRUD using Electron `safeStorage` only after gate success; verify ciphertext swap, restart, encryption failure, backend downgrade, and deletion cases.
- [ ] 2.3 Add redacted typed errors and sentinel scanning across logs, IPC, snapshots, crash fixtures, and serialized UI state; verify no password or ciphertext marker appears.

## 3. Detection, Consent, and Fill

- [ ] 3.1 Implement isolated form observation with minimal descriptors and ephemeral candidate lifecycle; verify hostile scripts cannot access the bridge or persist candidates.
- [ ] 3.2 Implement exact-origin/frame/document/gesture validation and single-use target-bound tokens; verify HTTP, lookalike, subdomain, port, cross-frame, stale DOM, replay, and other-tab cases fail.
- [ ] 3.3 Implement trusted fill that decrypts only after final validation and never returns plaintext to chrome IPC; verify authorized E2E fill works while all captured payloads remain secret-free.
- [ ] 3.4 Implement explicit save/update/never-save prompts; verify decline preserves prior data and timeout/navigation/tab-close clears candidates.

## 4. Metadata-Only Manager

- [ ] 4.1 Implement profile-scoped metadata list/search with origin, username presentation, and dates; verify the UI contains no reveal, copy, edit-secret, export, or ciphertext action.
- [ ] 4.2 Implement confirmed deletion of metadata and protected payload; verify deletion removes offers and leaves other profile records unchanged.
- [ ] 4.3 Add contract tests proving preload/IPC exposes no getter/export route and forged calls are rejected; verify packaged bundle inspection finds no forbidden capability names or debug secret logging.

## 5. Verification

- [ ] 5.1 Run PM-TM-1 adversarial suite and two-profile E2E for save, update, never-save, offer, fill, delete, restart, backend downgrade, and unavailable UI; verify deterministic pass/fail matches the matrix.
- [ ] 5.2 Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `openspec validate add-password-manager-autofill --strict`; verify all commands succeed before any matrix row is enabled.

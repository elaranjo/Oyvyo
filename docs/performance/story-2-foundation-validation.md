# Story 2: foundation validation

Run date: 2026-10-27

Host: macOS 26.6.2, arm64, Apple M2 Pro

Source revision: `76f3018a8dd754863a976d3c81c2c3a3d2719add` (`fix/google-login-security`)

Packaged `app.asar` SHA-256: `a9670caa2dd52c6affa01d1f99161c6900b51f90553706a6ef93285cf0aab481`

This report records fresh local evidence for master tasks 2.1 and 2.2. It does not close either task: native Windows/Linux builds and acceptance are still missing, and the installed print/display-capture UI paths are not fully verified.

## Task 2.1: dependencies and native runtime

| Check | Result |
| --- | --- |
| `npm run dependency:check-support` | Passed on Node 24.22.1, Rust 1.99.1, Electron 45.1.0; prerelease exceptions are printed with review date 2027-01-21. |
| `npm run smoke:native` | Passed; Electron loaded `better-sqlite3` 13.0.3 and RobotJS native APIs on macOS arm64. |
| `npm run smoke:electron` | Passed; Electron 45.1.0 / Chromium 156.0.8078.49 verified BrowserWindow, WebContentsView, isolated partition session, popup denial, and `beforeunload`. |
| Packaged resource verification | Existing macOS arm64 package has the stated `app.asar` hash and 27 resources; this is not a clean rebuild of every target. |
| Clean Rust build | Not completed. A fresh isolated target directory previously stopped with `No space left on device`; this host currently has 1.9 GiB free while the existing Rust target tree is 7.2 GiB. |
| Native CI | GitHub-hosted runs in this change were rejected before steps due account billing/spending-limit status (for example run `40598391290`). No Windows or Linux build result is inferred from those runs. |

Remaining: clean dependency installation and build, native build/acceptance on Windows x64 and Linux x64, and release signing. Windows Server 2025 CI would not itself prove the product's Windows 11 25H2+ support floor.

## Task 2.2: context isolation in the packaged app

`npm run smoke:packaged-profile-isolation` passed against the packaged macOS arm64 app using a generated temporary profile and loopback fixture. It verified profile-window creation/reuse; no cross-profile tabs, cookies, history, events, suggestions, or download records; private history/download isolation; privacy-safe log redaction; owner-scoped camera/microphone decisions, revocation and prompt routing; pending-prompt dismissal on navigation; and private-window teardown without blocking persistent windows.

The independent native runtime checks above passed as well. This smoke uses a fake camera device and does not establish real hardware consent. Unit tests cover macOS 15+ system-picker option routing and trusted-tab checks, but native OS consent, visible capture indicators, direct `MediaStreamTrack.ended` observation, stream cleanup on tab/window close, and Windows/Linux behavior remain open.

### Native print-to-PDF proof

The smoke helper now activates the local source-fixture tab and asserts it is active before printing. The native save dialog returned `status: success`; the complete `smoke:packaged-profile-isolation` run passed with `packagedPrintToPdf: true` and every profile/private isolation assertion true. Because the native panel defaulted to `Documents/Oyvyo profile isolation fixture.pdf`, the smoke's expected output path was set to that exact location for the successful integrated run.

After the smoke passed, the generated artifact was moved from Documents into `/tmp/oyvyo-story2-native-print-fixture.pdf`. It is a valid one-page PDF 1.4 (8,546 bytes); `pdftotext` extracted `local fixture`, confirming that the browser printed the controlled web fixture. The CUA still timed out when binding the Oyvyo window, so the native destination was selected manually. No test output remains in Documents. This closes the print-to-PDF evidence item on macOS, while master task 2.2 remains open for IPC, media lifecycle, capture-consent, and cross-platform criteria.

## Task 2.4: performance baseline

The cold-start 5/15/30-tab baseline and reproduction steps are in [story-2-local-baseline.md](/Users/ernanelaranjo/Projects/Aether-Browser/docs/performance/story-2-local-baseline.md), with aggregate data in [browser-runtime-darwin-arm64.json](/Users/ernanelaranjo/Projects/Aether-Browser/docs/performance/browser-runtime-darwin-arm64.json). It is one macOS arm64 host only. Warm runs, media/call workload, long-session stability, and native Windows/Linux measurements remain outstanding; no performance budgets are claimed.

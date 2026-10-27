# Browser production work: dependency map

This map is the execution order for `validate-browser-production-release`. A downstream change is not accepted while its prerequisite is open or inconclusive. The executable check is `npm run browser:gate -- <lifecycle|privileged|vault>`.

| Order | Foundation / change | Depends on | Blocks | Acceptance gate |
| --- | --- | --- | --- | --- |
| 1 | `update-browser-dependencies` | None | Native Electron and packaged runtime acceptance | Locked clean install, native modules/ABI, Electron smoke, reproducible package evidence for macOS arm64, Windows x64, Linux x64 |
| 2 | `enforce-browser-context-isolation` | 1 | Browser lifecycle, privileged IPC/page tools, vault and permissions | All 24 tasks; real Electron with two profiles and private context; no cross-window data/events; strict OpenSpec validation |
| 3 | `complete-browser-lifecycle-and-recovery` | 2 | Profile/session recovery acceptance | Restore, crash/write failure, multi-window and private-context journeys |
| 4 | `add-password-manager-autofill` / vault | 2 | Google/provider sign-in and stored credential acceptance | Supported OS key storage, origin-bound fill, consent, profile isolation and recovery proof |
| 5 | `optimize-browser-runtime-performance` | 2, then lifecycle/history foundations | Integrated release performance | Production artifact, privacy-safe traces, 5/15/30-tab baseline and comparable platform measurements |
| 6 | Remaining capability changes | 2 plus their domain owner changes | Final browser-only release gate | Acceptance evidence in the installed candidate per supported target |

## Story 2 status

| Master task | State | Evidence / remaining gate |
| --- | --- | --- |
| 2.1 Native dependency closure | Open | Current macOS arm64 package/native evidence is local: Electron 45.1.0/Chromium 156.0.8078.49, native module smoke, Electron API smoke, and 27-resource verification passed. The CI run for commit `136bb54` was blocked before steps by the account billing/spending-limit annotation; native Windows/Linux evidence and Windows 11 product-version acceptance remain open. |
| 2.2 Context isolation | In progress | Current macOS package hash `882a2e009557e267f589adb5699125d3424c1215159a69ea25eed5ba54fed5d1` passed packaged profile-isolation and private-history smokes, including private-window teardown, permission prompt routing, camera/microphone fake-device decisions, downloads, and profile/partition scoping. Strict schemas and selected post-await sender/owner checks cover privileged IPC; agent abort is owner-window scoped. Print/PDF acceptance, display capture and OS consent, direct stream-ended indicators/cleanup, remaining privileged IPC checks and native Windows/Linux journeys remain open. |
| 2.3 Dependency gates | Complete | This map and `browser:gate` are published. Lifecycle, privileged and vault gates were each verified to fail while isolation tasks and master 2.2 remain open. |
| 2.4 Performance baseline | In progress | Three cold runs per 5/15/30 scenario are recorded for freshly rebuilt macOS arm64 package hash `882a2e009557e267f589adb5699125d3424c1215159a69ea25eed5ba54fed5d1` (report `2026-10-27T22:34:05.696Z`). Startup p50/p95 is 343.5/3561.1, 323.5/336.5 and 331.1/362.4 ms; open is 77.4/1209.3, 77.4/85.1 and 75.3/81.9 ms; CPU p50 is 42.3/48.9/53.6%; RSS p50 is 976.3/1,901.0/3,194.1 MiB. The 5-tab group has preserved startup/open outliers; native Windows/Linux runs, warm/media/long-session and budgets remain open. |

## Gate semantics

`browser:gate` is fail-closed. It only returns READY after the master native dependency gate (2.1) and isolation gate (2.2) are checked and the isolation change has no open checklist items. An implementation or local unit test alone is not considered completion evidence. Cross-platform native execution must come from a runner for that platform.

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
| 2.1 Native dependency closure | Open | macOS arm64 package/native evidence is local. CI now pins `windows-2025` and `ubuntu-24.04` for native jobs, but those jobs have not run for this worktree; Windows 11 product-version acceptance remains separate. |
| 2.2 Context isolation | In progress | Current macOS package hash `cac246bd738feb5a0abdd503b4aa443488ba3ceb7397d5855d4fa49e93ea9085` passed profile/private-isolation and private-history smokes. Strict schemas and selected post-await sender/owner checks cover privileged IPC; agent abort is owner-window scoped. Private-close smoke fails on the same hash: diagnostics alternate between no `closed` event and a stall at private `session.clearStorageData()`; a sample showed `NSAlert.runModal`, with caller/title unknown. Desktop was locked so dialog visual inspection could not run. Media/print, teardown resolution, remaining async race coverage, and native Windows/Linux journeys remain open. |
| 2.3 Dependency gates | Complete | This map and `browser:gate` are published. Lifecycle, privileged and vault gates were each verified to fail while isolation tasks and master 2.2 remain open. |
| 2.4 Performance baseline | In progress | Three cold runs per 5/15/30 scenario are recorded for package hash `cac246bd738feb5a0abdd503b4aa443488ba3ceb7397d5855d4fa49e93ea9085` (report `2026-10-27T21:14:11Z`), macOS arm64. Startup p50/p95 is 332.9/377.5, 354.1/387.8 and 379.5/401.4 ms; CPU p50/p95 is 34.5/41.4, 34.8/37.9 and 32.4/43.0%; RSS p50 is 1,016.1/1,999.0/3,090.3 MiB. Earlier high 30-tab CPU median did not repeat. Native Windows/Linux measurements and warm/media/long-session remain open. |

## Gate semantics

`browser:gate` is fail-closed. It only returns READY after the master native dependency gate (2.1) and isolation gate (2.2) are checked and the isolation change has no open checklist items. An implementation or local unit test alone is not considered completion evidence. Cross-platform native execution must come from a runner for that platform.

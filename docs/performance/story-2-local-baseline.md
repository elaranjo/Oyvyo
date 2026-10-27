# Story 2.4: local production-runtime baseline

Run date: 2026-10-27
Host: macOS 26.6.2 (25G83), arm64, Apple M2 Pro, 10 logical cores, 16.0 GB RAM
Runtime: Oyvyo 0.1.0, Electron 45.1.0 / Chromium 156.0.8078.49
Build/benchmark host Node.js: v24.22.1 (pinned by `.nvmrc`)
Packaged `app.asar` SHA-256: `6766902c6a7bcdb92c976f7e5946d89bf2919c89c6fe409983e7f826c149825e`
Source revision: `a1efeb413961fab4594d7d5e7276bf0ecafd3f07`; source worktree was dirty during packaging.
Report generated: 2026-10-27T21:37:25.451Z.

This refresh measures the exact packaged source tree identified above (`sourceDirty: true`, source revision `4799a674ad78a004a9c7a1c373d0f5d47ff23173`). The app was packaged unsigned because the available Developer ID certificates are expired; this is local runtime evidence, not a release artifact. The harness reports process-specific RSS by OS process command line and CPU by Chromium process type. This makes renderer/GPU contribution visible while retaining aggregate measurements.

## Reproduce

Build the macOS arm64 directory package, then run three cold launches for every tab count:

```sh
npm run package:dir:mac
OYVYO_BENCH_REPETITIONS=3 OYVYO_BENCH_FIXTURE_TIMEOUT_MS=60000 npm run benchmark:browser
```

The harness uses an isolated temporary profile for each run and deterministic HTTP pages served on loopback. It creates 5, 15, or 30 total tabs, waits for each fixture DOM to become ready, invokes tab switch and close through the packaged preload, and deletes the temporary profile after app exit. It records no fixture URL, profile identifier, credentials, or page content. The report includes cold-start timing, p50/p95 and standard deviation for operations, aggregate process-tree RSS/CPU/handles, RSS by process role, CPU by Chromium process type, OS/hardware metadata, and the packaged asar hash.

Full raw aggregate report: [browser-runtime-darwin-arm64.json](/Users/ernanelaranjo/Projects/Aether-Browser/docs/performance/browser-runtime-darwin-arm64.json).

## Results

Times are milliseconds, RSS is MiB, CPU is aggregate process-tree CPU percent, and handles are open OS handles. P50/P95 use three independent cold runs; tab operation samples include every created tab across those runs. Resource samples were taken after a five-second settle with three three-second intervals per run, then once more five seconds after closing the benchmark tabs. RSS/process/handle counts come from the OS process tree; CPU time is summed from Chromium per-process `SystemInfo.getProcessInfo` counters. Process RSS is grouped using OS command-line types; CPU is grouped by Chromium process type. The per-process snapshots for a run are not additive across time and should be compared within the same target/OS build.

| Total tabs | Startup p50/p95 | Open p50/p95 | Switch p50/p95 | Close p50/p95 | Idle RSS p50/p95 | Idle CPU p50/p95 | Idle handles p50/p95 | RSS after closing tabs p50 | Handles after closing tabs p50 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 326.9 / 348.3 | 79.6 / 154.6 | 2.1 / 6.2 | 4.1 / 7.7 | 1,016.8 / 1,018.7 | 39.2 / 40.8% | 482 / 484 | 660.0 | 354 |
| 15 | 331.0 / 331.8 | 79.9 / 90.3 | 2.3 / 3.7 | 2.4 / 4.5 | 1,991.9 / 1,996.3 | 39.3 / 49.9% | 802 / 803 | 721.5 | 354 |
| 30 | 330.1 / 332.3 | 76.4 / 83.0 | 2.4 / 4.5 | 2.3 / 4.8 | 3,390.3 / 3,402.9 | 43.9 / 52.7% | 1,282 / 1,282 | 752.7 | 354 |

CPU p50 rose from 39.2% at 5 tabs to 43.9% at 30 tabs, with 52.7% p95 at 30 tabs; this run shows a moderate increase that requires cross-run/platform comparison before setting a budget. Post-close RSS p50 was 660.0, 721.5, and 752.7 MiB, with 354 handles in each scenario. These single-host samples are diagnostic and do not establish budgets or prove resource behavior during long sessions.

## Limits and remaining acceptance

This report proves only a local macOS arm64 run. Windows x64 and Linux x64 still need native packaged runs using the same harness and comparable repetition/environment controls. The run used three cold launches per count; it does not include warm-launch, video/call, long-session, startup flamegraphs, or CPU allocation profiles. No release budgets are inferred from this baseline. Therefore master task 2.4 remains open until per-target evidence and the remaining scenarios are present.

# Story 2.4: local production-runtime baseline

Run date: 2026-10-27
Host: macOS 26.6.2 (25G83), arm64, Apple M2 Pro, 10 logical cores, 16.0 GB RAM
Runtime: Oyvyo 0.1.0, Electron 45.1.0 / Chromium 156.0.8078.49
Build/benchmark host Node.js: v24.22.1 (pinned by `.nvmrc`)
Packaged `app.asar` SHA-256: `e6e02e273b7315ff85107ebedd109c2a1835498bdcd18ccf256ae37f3f5177e7`
Source revision: `52b63fb985cf13e7f118217c7b4baf91d439a408`; source worktree was dirty during measurement.
Report generated: 2026-10-27T22:03:12.732Z.

This refresh measures the packaged app identified above (`sourceDirty: true`, source revision `52b63fb985cf13e7f118217c7b4baf91d439a408`). The app was packaged unsigned because the available Developer ID certificates are expired; this is local runtime evidence, not a release artifact. The harness reports process-specific RSS by OS process command line and CPU by Chromium process type. This makes renderer/GPU contribution visible while retaining aggregate measurements.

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
| 5 | 281.8 / 290.5 | 74.1 / 102.2 | 2.2 / 3.0 | 2.5 / 4.4 | 987.7 / 995.0 | 50.0 / 53.1% | 484 / 484 | 640.3 | 356 |
| 15 | 280.7 / 282.6 | 73.3 / 77.4 | 2.0 / 3.4 | 1.9 / 3.8 | 1,903.1 / 1,906.0 | 53.6 / 55.0% | 796 / 804 | 670.6 | 348 |
| 30 | 278.6 / 283.5 | 73.6 / 81.6 | 2.4 / 4.0 | 2.0 / 3.7 | 3,302.2 / 3,327.4 | 54.0 / 55.1% | 1,284 / 1,284 | 744.5 | 356 |

CPU p50 was 50.0%, 53.6%, and 54.0% at 5, 15, and 30 tabs. CPU rises with tab count in this sample; additional targets and repeated run comparisons are required before setting a budget. Post-close RSS p50 was 640.3, 670.6, and 744.5 MiB, with 356, 348, and 356 handles respectively. These single-host samples are diagnostic and do not establish budgets or prove resource behavior during long sessions.

## Limits and remaining acceptance

This report proves only a local macOS arm64 run. Windows x64 and Linux x64 still need native packaged runs using the same harness and comparable repetition/environment controls. The run used three cold launches per count; it does not include warm-launch, video/call, long-session, startup flamegraphs, or CPU allocation profiles. No release budgets are inferred from this baseline. Therefore master task 2.4 remains open until per-target evidence and the remaining scenarios are present.

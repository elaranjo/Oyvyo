# Story 2.4: local production-runtime baseline

Run date: 2026-10-27
Host: macOS 26.6.2 (25G83), arm64, Apple M2 Pro, 10 logical cores, 16.0 GB RAM
Runtime: Oyvyo 0.1.0, Electron 45.1.0 / Chromium 156.0.8078.49
Build/benchmark host Node.js: v24.22.1 (pinned by `.nvmrc`)
Packaged `app.asar` SHA-256: `cac246bd738feb5a0abdd503b4aa443488ba3ceb7397d5855d4fa49e93ea9085`
Source revision: `a1efeb413961fab4594d7d5e7276bf0ecafd3f07`; source worktree was dirty during packaging.
Report generated: 2026-10-27T21:14:11.749Z.

This refresh measures the exact packaged source tree identified above (`sourceDirty: true`). The app was packaged unsigned because the available Developer ID certificates are expired; this is local runtime evidence, not a release artifact. The harness reports process-specific RSS by OS process command line and CPU by Chromium process type. This makes renderer/GPU contribution visible while retaining aggregate measurements.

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
| 5 | 332.9 / 377.5 | 83.4 / 147.8 | 2.2 / 8.6 | 3.9 / 9.5 | 1,016.1 / 1,026.2 | 34.5 / 41.4% | 484 / 485 | 654.9 | 356 |
| 15 | 354.1 / 387.8 | 79.3 / 88.0 | 2.2 / 4.0 | 2.6 / 5.0 | 1,999.0 / 1,999.7 | 34.8 / 37.9% | 804 / 804 | 726.0 | 356 |
| 30 | 379.5 / 401.4 | 80.5 / 101.7 | 2.8 / 5.0 | 2.7 / 5.4 | 3,090.3 / 3,428.7 | 32.4 / 43.0% | 1,284 / 1,285 | 625.3 | 356 |

The earlier run's high 30-tab CPU median did not repeat: this run measured 34.5%, 34.8%, and 32.4% CPU p50 for 5, 15, and 30 tabs. The 30-tab p95 was 43.0%, so the sample still captures variability but does not show a monotonic CPU increase. Post-close RSS p50 was 654.9, 726.0, and 625.3 MiB, with 356 handles in each scenario. These single-host samples are diagnostic and do not establish budgets or prove private-window teardown.

## Limits and remaining acceptance

This report proves only a local macOS arm64 run. Windows x64 and Linux x64 still need native packaged runs using the same harness and comparable repetition/environment controls. The run used three cold launches per count; it does not include warm-launch, video/call, long-session, startup flamegraphs, or CPU allocation profiles. No release budgets are inferred from this baseline. Therefore master task 2.4 remains open until per-target evidence and the remaining scenarios are present.

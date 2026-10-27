# Story 2.4: local production-runtime baseline

Run date: 2026-10-27
Host: macOS 26.6.2 (25G83), arm64, Apple M2 Pro, 10 logical cores, 16.0 GB RAM
Runtime: Oyvyo 0.1.0, Electron 45.1.0 / Chromium 156.0.8078.49
Build/benchmark host Node.js: v24.22.1 (pinned by `.nvmrc`)
Packaged `app.asar` SHA-256: `5e89dd231dc8f53e46de5b169642d6484a6e2c5220251d740e5bc5be7623ef04`
Source revision: `2cb13e32507ca75d292aeeb428af50c420ba345b`; source worktree was dirty during measurement.
Report generated: 2026-10-27T22:16:43.165Z.

This refresh measures the packaged app identified above (`sourceDirty: true`, source revision `2cb13e32507ca75d292aeeb428af50c420ba345b`). The package includes the synchronous download-path/dialog handling changes from the current dirty worktree. It was unsigned because the available Developer ID certificates are expired; this is local runtime evidence, not a release artifact. The harness reports process-specific RSS by OS process command line and CPU by Chromium process type. This makes renderer/GPU contribution visible while retaining aggregate measurements.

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
| 5 | 282.5 / 282.9 | 74.9 / 97.0 | 2.2 / 4.6 | 2.7 / 4.1 | 982.9 / 992.6 | 47.2 / 50.7% | 484 / 484 | 640.4 | 356 |
| 15 | 280.9 / 282.3 | 73.9 / 76.6 | 2.1 / 3.2 | 1.9 / 3.6 | 1,911.1 / 1,927.5 | 53.4 / 54.5% | 801 / 801 | 680.3 | 353 |
| 30 | 281.5 / 281.7 | 74.1 / 80.8 | 2.5 / 4.8 | 2.0 / 3.7 | 3,278.8 / 3,320.7 | 51.5 / 54.1% | 1,284 / 1,284 | 743.5 | 356 |

CPU p50 was 47.2%, 53.4%, and 51.5% at 5, 15, and 30 tabs. The shape is not monotonic in this sample; additional targets and repeated comparisons are required before setting a budget. Post-close RSS p50 was 640.4, 680.3, and 743.5 MiB, with 356, 353, and 356 handles respectively. These single-host samples are diagnostic and do not establish budgets or prove resource behavior during long sessions.

## Limits and remaining acceptance

This report proves only a local macOS arm64 run. Windows x64 and Linux x64 still need native packaged runs using the same harness and comparable repetition/environment controls. The run used three cold launches per count; it does not include warm-launch, video/call, long-session, startup flamegraphs, or CPU allocation profiles. No release budgets are inferred from this baseline. Therefore master task 2.4 remains open until per-target evidence and the remaining scenarios are present.

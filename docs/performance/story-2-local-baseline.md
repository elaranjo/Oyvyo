# Story 2.4: local production-runtime baseline

Run date: 2026-10-27
Host: macOS 26.6.2 (25G83), arm64, Apple M2 Pro, 10 logical cores, 16.0 GB RAM
Runtime: Oyvyo 0.1.0, Electron 45.1.0 / Chromium 156.0.8078.49
Build/benchmark host Node.js: v24.22.1 (pinned by `.nvmrc`)
Packaged `app.asar` SHA-256: `a9670caa2dd52c6affa01d1f99161c6900b51f90553706a6ef93285cf0aab481`
Source revision: `18b1bbb7f5bc9bfcce1807aa5a3effde97fec601`; source worktree was dirty during measurement.
Report generated: `2026-10-27T22:53:06.636Z`.

The package was rebuilt from the current checkout and verified for 27 macOS arm64 resources before measurement. Signing was skipped because the available Apple certificates are expired; this is local runtime evidence, not a release artifact. The harness uses an isolated temporary profile and deterministic loopback pages, records only aggregate performance/process data, and deletes the profile after each run.

## Reproduce

Build the macOS arm64 directory package, then run three cold launches for every tab count:

```sh
npm run package:dir:mac
OYVYO_BENCH_REPETITIONS=3 OYVYO_BENCH_FIXTURE_TIMEOUT_MS=60000 npm run benchmark:browser
```

The harness creates 5, 15, or 30 tabs, waits for each local fixture DOM, measures tab open/switch/close, samples process-tree RSS/CPU/handles, and records process-specific RSS and Chromium process CPU. It writes no fixture URL, profile identifier, credentials, or page content.

Full aggregate report: [browser-runtime-darwin-arm64.json](/Users/ernanelaranjo/Projects/Aether-Browser/docs/performance/browser-runtime-darwin-arm64.json).

## Results

Times are milliseconds, memory is MiB, and CPU is aggregate process-tree CPU percent. Startup p95 has only three samples and therefore equals the maximum for that scenario; operation p95 uses the tab-level samples. Do not interpret these small samples as release budgets.

| Total tabs | Startup p50/p95 | Open p50/p95 | Switch p50/p95 | Close p50/p95 | Idle RSS p50/p95 | Idle CPU p50/p95 | Handles p50/p95 | RSS after close p50 | Handles after close p50 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 284.0 / 284.3 | 75.3 / 97.4 | 2.3 / 3.0 | 2.8 / 4.1 | 983.5 / 996.6 | 48.6 / 51.0% | 484 / 484 | 638.0 | 356 |
| 15 | 278.6 / 286.2 | 73.8 / 80.0 | 1.9 / 3.5 | 2.0 / 3.8 | 1,918.9 / 1,919.7 | 49.2 / 54.3% | 804 / 804 | 688.3 | 356 |
| 30 | 282.5 / 284.6 | 73.9 / 78.9 | 2.5 / 4.6 | 2.0 / 4.0 | 3,301.5 / 3,317.4 | 54.2 / 58.0% | 1,284 / 1,284 | 739.7 | 356 |

The three cold runs have small startup dispersion on this host. Median CPU and RSS rise with tab count in this sample. Closing tabs returns open handles to 356; RSS remains about 638–740 MiB. These are diagnostic observations from one host; they do not establish leak-free long sessions or acceptable budgets.

## Limits and remaining acceptance

This report proves one local macOS arm64 run only. Windows x64 and Linux x64 still need native packaged runs with the same harness and comparable repetitions. The run does not include warm launch, video/calls, long sessions, startup flamegraphs, or CPU allocation profiles. No release budgets are inferred. Master task 2.4 remains open until per-target evidence and the remaining scenarios are collected.

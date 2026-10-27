# Story 2.4: local production-runtime baseline

Run date: 2026-10-27
Host: macOS 26.6.2 (25G83), arm64, Apple M2 Pro, 10 logical cores, 16.0 GB RAM
Runtime: Oyvyo 0.1.0, Electron 45.1.0 / Chromium 156.0.8078.49
Build/benchmark host Node.js: v24.22.1 (pinned by `.nvmrc`)
Packaged `app.asar` SHA-256: `882a2e009557e267f589adb5699125d3424c1215159a69ea25eed5ba54fed5d1`
Source revision: `136bb54e2c94b8ea4b9387080655e6ca6ecececf`; source worktree was dirty during measurement.
Report generated: `2026-10-27T22:34:05.696Z`.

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
| 5 | 343.5 / 3,561.1 | 77.4 / 1,209.3 | 2.5 / 73.4 | 3.0 / 6.1 | 976.3 / 989.0 | 42.3 / 46.1% | 484 / 484 | 630.2 | 356 |
| 15 | 323.5 / 336.5 | 77.4 / 85.1 | 2.1 / 3.8 | 2.1 / 4.5 | 1,901.0 / 1,915.0 | 48.9 / 51.8% | 804 / 804 | 671.5 | 356 |
| 30 | 331.1 / 362.4 | 75.3 / 81.9 | 2.4 / 4.5 | 2.1 / 4.0 | 3,194.1 / 3,309.8 | 53.6 / 55.0% | 1,282 / 1,282 | 689.8 | 354 |

The 5-tab group contains startup and open-operation outliers (3,561 ms and 1,209 ms); these are retained in the report rather than discarded. Median CPU and RSS rise with tab count in this sample. Closing tabs returns open handles close to the same range (354–356), while RSS remains 630–690 MiB. These are diagnostic observations from one host; they do not establish leak-free long sessions or acceptable budgets.

## Limits and remaining acceptance

This report proves one local macOS arm64 run only. Windows x64 and Linux x64 still need native packaged runs with the same harness and comparable repetitions. The run does not include warm launch, video/calls, long sessions, startup flamegraphs, or CPU allocation profiles. No release budgets are inferred. Master task 2.4 remains open until per-target evidence and the remaining scenarios are collected.

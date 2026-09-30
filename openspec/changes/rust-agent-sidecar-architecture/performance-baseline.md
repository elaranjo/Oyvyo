# Startup and model runtime measurements

Measurements were taken on the reference machine: Apple M2 Pro, 16 GiB RAM, macOS 26.6.2, arm64, Electron 39.0.0. These are observations from one developer machine, not release guarantees.

## Pre-sidecar baseline

The historical build at `088ea18f07303580c954e3b328246f469cb12909` was launched with an isolated user-data directory and the existing Laya bundle. Temporary instrumentation recorded Electron readiness, agent initialization, browser window creation, and Laya state transitions.

| Measurement | Observed |
| --- | ---: |
| Electron ready | 179 ms |
| Agent initialization complete | 232 ms |
| Browser window ready | 515 ms |
| Laya load began | 3,658 ms |
| Laya ready | 5,006 ms |
| Electron process RSS during Laya load | about 1.78 GiB transient |
| Electron process RSS after startup | about 442 MiB |
| Electron physical footprint at 70 seconds (`vmmap -summary`) | 1.5 GiB |

The browser window opened while Laya was still loading. The 1.78 GiB value is a sampled RSS value, while the later 1.5 GiB value is macOS physical footprint; they are different measurements and should not be compared as though they were the same metric.

## Rust sidecar after migration

The release sidecar was launched directly with the installed, hash-verified Laya bundle and staged ONNX Runtime. `src/scripts/benchmark_laya_startup.cjs` sends the protocol handshake, requests Laya preparation, polls readiness, samples sidecar memory with `vmmap`, and requests graceful shutdown.

| Measurement | Observed |
| --- | ---: |
| Sidecar protocol ready | 63 ms |
| Laya ready from benchmark process launch | 35,503 ms |
| Sidecar RSS when Laya became ready | 457,664 KiB |
| Sidecar CPU sample when Laya became ready | 0% |
| Sidecar physical footprint once Laya was ready | 1.4 GiB |
| Sidecar shutdown | clean |

Three runs measured Laya readiness at 10.6, 24.8, and 35.5 seconds. A separate point sample at six seconds observed 100% CPU with 7 MiB RSS while loading; the latest run observed 0% CPU at readiness. These are point samples, not a CPU profile. The spread shows that a single run is not a reliable latency guarantee; repeat under controlled cold/warm cache conditions before setting a regression threshold.

## Packaged local model runtime

On 2026-09-30, `npm run package:dir:mac` built an unsigned macOS arm64 app directory. The packaged-resource verifier found all 24 expected resources. The packaged sidecar passed handshake, ping, and graceful shutdown, and the packaged llama.cpp worker loaded successfully.

The end-to-end sidecar smoke then used the worker inside the package with the selected local models:

| Model path | Observed result |
| --- | --- |
| Qwen2.5-0.5B-Instruct, reasoning | Model loaded; structured reasoning smoke passed; measured response time 87 ms after 489 ms model-load time |
| ShowUI-2B with compatible `mmproj` | Both GGUF files loaded; visual grounding smoke passed in 3,956 ms after about 4,947 ms model-load time |

The worker and libraries came from the packaged app resources, so this macOS run did not require a separately installed llama.cpp. Windows and Linux package evidence is still required before making that claim for every supported release target.

## Limits and follow-up

- The historical build's actual first-window latency was measured; a directly comparable current full-app first-window latency was not captured in this run.
- The Laya memory sample is the sidecar physical footprint; a controlled full-browser process-tree peak is still needed.
- ShowUI inference passed, but its peak memory was not sampled.
- No cold/warm repeated sample set or statistically useful CPU profile is recorded yet.
- The current installer directory was unsigned because the available Apple signing identities were expired. Signing and notarization must be validated with a valid release identity.
- Windows x64 and Linux x64 native build, runtime, signing, and clean-install checks remain open.

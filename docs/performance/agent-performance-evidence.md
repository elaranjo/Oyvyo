# Producing agent performance evidence

`npm run performance:evidence:agent -- <repo> <manifest.json> <identity.json> <baseline-runs.json> <candidate-runs.json> <browser-runtime-candidate.json> <browser-runtime-regression.json> <new-output-dir>`
normalizes reviewed measurements into the receipts consumed by `agent_candidate_gate.cjs`.
The output directory must not exist yet. This command does not launch Oyvyo, collect measurements,
verify that a run was native, sign evidence, or authorize release. Keep the raw reports and native
run provenance with the performance gate report; this normalizer is not an attestation boundary.

The browser runtime regression receipt is bound to the same measured candidate report. It carries
the target, source revision, and SHA-256 hashes for the packaged ASAR, executable, and sidecar;
admission checks these values against the candidate report and the release manifest. The candidate
report itself is included in the evidence references, so the receipt cannot be detached from a
different target or source revision without failing admission. These hashes identify the measured
runtime package; they do not independently prove that an installer was produced from those bytes.

## Baseline input

The baseline file is JSON with exactly these top-level fields:

```json
{
  "target": "darwin-arm64",
  "nativeTarget": "darwin-arm64",
  "synthetic": false,
  "sourceRevision": "<immutable Git commit>",
  "hardwareFingerprint": "<64 lowercase hex characters>",
  "methodologyFingerprint": "<64 lowercase hex characters>",
  "runs": [
    { "runId": "base_01", "metrics": { "coldStartupMs": 0, "warmStartupMs": 0, "firstFeedbackMs": 0, "correctDeliveryMs": 0, "providerCallsPerTask": 2, "cpuPercent": 0, "rssMiB": 0, "queueWaitMs": 0, "cancelAckMs": 0, "postReleaseGrowthMiB": 0 }, "providerRequestSequences": [101, 102] }
  ],
  "soakPolicy": { "minimumDurationSeconds": 1200, "minimumReleaseCycles": 12, "minimumSamples": 1200, "minimumPostReleaseSamples": 36, "maximumObservedGapSeconds": 5 },
  "soakRuns": [
    { "runId": "base_01", "durationSeconds": 1200, "releaseCycles": 12, "sampleCount": 1200, "postReleaseSampleCount": 36, "maximumObservedGapSeconds": 1.3, "capabilityReleased": true }
  ]
}
```

O objeto `soakRuns` acima está abreviado para legibilidade; cada linha real precisa incluir as
12 estruturas `cycles` completas, além de `sampleElapsedMs` com um timestamp monotônico em
milissegundos por observação de processo.

Use at least three independent runs with unique `runId`s. Baseline and candidate run IDs must be
disjoint so one recorded run cannot be reused on both sides of the comparison. Each run has one finite, non-negative
value for every metric shown. The source revision must exist in the repository; its fingerprint is
calculated from the immutable Git tree. Hardware and methodology fingerprints must identify the
same native host cohort and measurement protocol used for the candidate. Retain the descriptors
and raw observations in the evidence bundle so a reviewer can inspect what those hashes represent.

Each `soakRuns` row must correspond, in order, to a unique run ID in `runs`. The validator
requires at least 20 minutes, 12 release cycles, 1,200 process samples, 36 post-release samples,
no observed gap above 5 seconds, and confirmed release for every run. `sampleElapsedMs` is
normalized to the soak start; its length must equal `sampleCount`, timestamps must strictly increase,
and the gate recomputes the largest gap and verifies that both the first and final observations cover
the declared 20-minute window. Each row also retains exactly
12 sanitized `cycles`; every cycle records `releasedAtElapsedMs` plus `releasedWorkers`, `emptyQueues`, and `sidecarReady` as
true, followed by three post-release samples containing finite, non-negative `rssMiB`, `heapUsedMiB`, and
`externalMiB` and an `elapsedMs` timestamp that must occur in the full process timeline in strict
order and after the cycle release timestamp. Release timestamps must increase across cycles and fall
within the observed process timeline. The gate independently computes `postReleaseGrowthMiB` as the greatest positive
tail-minus-warm median across those memory series (warm: cycles 2–4; tail: cycles 10–12), then
checks that the per-run metric and receipt match the raw samples. These memory samples are sanitized
from the source soak report; process IDs and command lines are not admitted to the performance input.
These minimums follow the
existing 20-minute/12-cycle measurement protocol in
[`macos-model-resource-soak/configuration.json`](../evidence/complete-agent-architecture/macos-model-resource-soak/configuration.json);
that historical local-model experiment is protocol precedent only and does not count as evidence
for the current external-provider candidate.

## Candidate input

The candidate file has exactly `target`, `nativeTarget`, `synthetic`,
`hardwareFingerprint`, `methodologyFingerprint`, and `checks`. Set `nativeTarget` to the actual
host target and `synthetic` to `false` only for real native runs; both baseline and candidate must
match the target being admitted. Its fingerprints must equal the baseline fingerprints. `checks` contains one entry for
each of `cold-warm`, `p50-p95`, `provider-calls`, `cpu-memory`, `queues-cancel`, and `prolonged-release`. Each entry
has `runs` in the same format as the baseline, but `metrics` contains only the metrics owned by
that check:

| Check | Metrics | Required assertions |
| --- | --- | --- |
| `cold-warm` | `coldStartupMs`, `warmStartupMs` | `coldLaunchesCompleted`, `warmLaunchesCompleted` |
| `p50-p95` | `firstFeedbackMs`, `correctDeliveryMs` | `firstFeedbackObserved`, `correctDeliveryObserved` |
| `provider-calls` | `providerCallsPerTask` | `providerCallsCorrelatedToTask` |
| `cpu-memory` | `cpuPercent`, `rssMiB` | `browserAndSidecarIncluded`, `allSamplesCaptured` |
| `queues-cancel` | `queueWaitMs`, `cancelAckMs` | `queuedCancellationNotDispatched`, `followingRequestCompleted`, `queueBounded` |
| `prolonged-release` | `postReleaseGrowthMiB` | `soakCompleted`, `capabilityReleased`, `postReleaseGrowthWithinBudget`, plus one quantitatively validated `soakRuns` row per run |

Assertions must be booleans observed in the run protocol; the normalizer requires the exact keys.
The baseline and the prolonged-release candidate receipt also carry `soakPolicy` and `soakRuns`;
the candidate gate independently validates duration, cycles, sample counts, maximum gap, and
capability release rather than trusting `soakCompleted` alone.
The cycle series must be identical in the raw input and receipt, and its computed retained-growth
value must match the corresponding run metric in both baseline and candidate data.
False operational assertions remain visible in a failed receipt, and a missing/invalid assertion
schema or over-budget check blocks admission. A runtime regression result also produces a blocked
performance report instead of being treated as a missing sample. Percentiles use nearest-rank p50/p95; standard deviation is
population standard deviation. Budgets are derived per metric as baseline quantile plus the larger
of 20% of that quantile or three baseline standard deviations.

`providerCallsPerTask` counts logical provider requests correlated to one task by numeric request
sequence, including requests that returned an error. It does not count HTTP retries, tokens, or
billable units. Record provider and native target alongside each raw run. Aggregate only when each
provider request has one unambiguous task owner; a missing or ambiguous sequence invalidates the
correlation assertion rather than being counted as zero. Runs whose metrics include this field must
also include `providerRequestSequences`, the unique positive request sequence IDs for that task. The
normalizer derives the count by requiring the array length to equal `providerCallsPerTask`; it does
not accept a caller-supplied total without the sequence list. Sequence IDs are process-local, so
they need only be unique within one run.

For queue work, `onQueueMetrics` provides bounded wait observations correlated by numeric request
sequence. New records label the `inbox` wait (JSONL admission until the serialized actor dequeues
the request) and, for `MacroPlan`, the `provider_worker` wait (worker-channel admission until a
provider worker starts it). These waits are sequential for one `MacroPlan`; the queue analyzer sums
them into `queueMs` while retaining `queueStages`. It rejects duplicate rows for one stage as
ambiguous. Legacy stage-less records are interpreted as `inbox`; this preserves older reports.
The stage metric is emitted only when `OYVYO_BENCHMARK_IPC_METRICS=1`, contains no request content,
and does not by itself measure total delivery latency. With the same flag, request telemetry also
records `cancelAckMs` only when an abort ends in a confirmed `AbortError`; unconfirmed cancellation
and ordinary request duration do not become acknowledgment samples. `summarize_delivery_request_costs.cjs`
preserves that field while keeping it separate from total request duration. The queue and
cancellation scenario still needs its independent operational assertions and repeated native run
records.

Completion diagnostics also record `model-capability-checked` wall-clock latency, the closed capability
status and processing source, and whether the sidecar returned a cached result. This separates the
initial synthetic visual-capability probes from later visual inference when explaining request-to-delivery
time. The event drops model identity, page content, provider response and image bytes. It is diagnostic
breakdown data only; it is not a performance-gate metric or a latency budget until repeated native
cohorts and a comparable measurement method are established.

Use `node src/scripts/smoke_queue_stage_metrics.cjs <sidecar> <new-report.json>` for a focused,
loopback-only smoke of the stage labels and bounded worker queue. It sends three synthetic
`MacroPlan` requests to a local Ollama-compatible fixture, expects two concurrent workers, and
checks that each request has one inbox and one worker wait record. The delayed third request should
show worker-queue wait. This validates wiring and correlation on that sidecar build only; it is not
a provider latency baseline, packaged-browser measurement, resource sample, or release gate.

`summarize_first_answer_delivery.cjs` treats one or both recognized queue stages as one logical
request sample, sums their sequential waits, and reports `inbox` and `provider_worker` distributions
separately. A duplicate row for one stage, an unknown stage, or an invalid duration stays ambiguous;
older stage-less rows remain `inbox` samples. This keeps request-to-correct-delivery reports useful
after the queue metric gains stage attribution.

Provider/planning IPC records are included even when no HTTP transport started. This preserves queue
wait evidence for a request cancelled before dispatch and keeps `logicalRequests` distinct from
`transportAttempts`. The two counts can differ legitimately; missing/ambiguous request sequences are
not guessed into a queue sample.

Queue records that cannot be joined are counted separately as missing sequence, missing IPC request,
ambiguous IPC ownership, or a non-provider request. They are excluded from provider queue distributions
instead of disappearing or being assigned by guess.

The packaged smoke also records malformed JSON diagnostics independently from bounded-buffer overflow
for each telemetry array. The summary exposes `mayBeTruncated` separately from `mayBeIncomplete`; a
parse failure invalidates completeness without being mislabeled as a full buffer. Log lines are
classified by their metric marker before parsing JSON, so a truncated payload that no longer matches
the full JSON-line shape is still counted as invalid.

The performance evidence normalizer derives `nativeTarget` from its own `process.platform` and
`process.arch` and refuses measurements labeled for another supported target. This prevents a
cross-host or cross-build report from passing merely because its input repeats the candidate's
target string. It does not authenticate the source of the numeric observations; their provenance
still requires the candidate's reviewed, hash-bound evidence and release attestation.

The browser runtime regression receipt embeds the frozen policy, including the baseline samples,
and binds it with `policySha256`. Production and admission recompute every p50/p95/max limit from
the recorded baseline using the declared margin. The receipt must cover the 5-, 15-, and 30-tab
scenarios and all seven browser/resource metrics. A claimed `within-budget` result with an
incomplete matrix, changed policy hash, or rehashed limit that does not follow the baseline is
rejected by both evidence production and release admission.

Provider transport records may also contain `planningPhase`, restricted to
`local_planning`, `external_planning`, `local_assistance_review`, or
`external_assistance_review`. The sidecar scopes this label to the active inference lease and
emits it only with benchmark network metrics enabled. It identifies the phase surrounding each
HTTP transport, not the model's internal work, and contains no prompt, page text, response, URL,
or credential. Older reports without the field remain valid; reports with several transports for
one IPC request must treat their summed durations as a cost total, not automatically as wall time.
The request correlator reports transport count, total and longest transport durations, outcomes,
and duration sums by recognized planning phase; older transports without a phase are counted as
unclassified instead of being assigned by guess.

The packaged smoke can collect a post-task process-tree window with
`OYVYO_SMOKE_POST_TASK_RELEASE_MS=<4000..1800000>`, together with
`OYVYO_SMOKE_RESOURCE_METRICS=1` and `OYVYO_SMOKE_CHAT_METRICS=1`. It samples after one chat task
reaches a terminal outcome, records the outcome, process-tree RSS/CPU distribution, start/end RSS,
whether the sidecar remains present, and a sanitized `sampleTimeline` of monotonic elapsed time,
`rssMiB`/`rssMiBByProcessType`, process count, sidecar presence, and the maximum observed sample gap
(without PIDs or command lines).
This is an instrumentation window for a single task; it
does not prove prolonged-session stability, repeated release behavior, or resource ownership.
It additionally samples CDP `JSHeapUsedSize` for the smoke UI renderer as `rendererJsHeapUsedMiB`,
with a separate elapsed timestamp because that query follows the OS RSS sample;
this excludes website renderers, Electron main, and the native sidecar, and is not interchangeable
with the gate's `heapUsedMiB` or `externalMiB`. The report still lacks explicit worker/queue release
assertions required by the soak gate. Those claims still require repeated workload cycles and a
baseline-derived budget.
The smoke refuses to emit this window unless it observed a terminal outcome and records the renderer
busy/error state and cancel-control visibility at that boundary; an incomplete or timed-out task
cannot be recorded as an `unknown` release sample. Its target sample interval is one second, which
can supply the policy's 1,200-sample minimum during a 20-minute observation if the host collector
keeps the observed gaps within the five-second limit; actual count and gaps remain part of the receipt.

The first-answer delivery cohort builder also binds every input run to the expected `app.asar` and
sidecar hashes and rejects a cohort whose OS, architecture, OS release, CPU, core count, or memory
differs. Its output fingerprints the sanitized host descriptor. Historical reports missing per-run
identity metadata remain usable as historical summaries, but cannot be reassembled into a verified
same-candidate/same-host cohort.

## Evidence handling

The output contains a ready-to-assemble `performance.json`, `performance-baseline-source.json`,
the baseline receipt, one receipt per check, the browser runtime regression receipt and the
sanitized measurement inputs. `performance.json` contains hashed references to those files and
the exact check names consumed by the candidate gate. Feed this report directory to
`candidate_evidence_bundle.cjs`. Preserve package hashes, host/method descriptors, and original
benchmark reports beside them. Never use synthetic
fixtures as native measurements or combine different targets, candidates, hardware cohorts, or
methodologies. A generated `passed` receipt only means the supplied numbers satisfy this contract;
the release gate and its provenance verification still have to accept the complete candidate.

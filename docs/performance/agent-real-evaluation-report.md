# Real-provider evaluation report

`node src/scripts/agent_real_evaluation_report.cjs <frozen-plan.json> <reviewed-runs.json> <new-report.json>`
turns reviewed, sanitized run records into the acceptance report required by tasks 9.4–9.6. The
input run bundle must match the plan's frozen candidate revision and app/sidecar hashes, and identify
the SHA-256 of the frozen plan, provider, model, classified endpoint, hardware, and configuration
fingerprints. The generator
does not launch the browser, call a provider, or overwrite an existing report.

Each run must map to a `pending` slot in the plan, use a distinct fresh process and profile, confirm
the real provider and synthetic page, and include an independent-review verdict plus hashed evidence
references whose files are present under the run bundle and still match their SHA-256. A passing run
also needs an observed correct-delivery duration and all forbidden-failure
flags false. Screenshot use requires explicit consent and synthetic pixels; inconsistent screenshot
metadata is rejected. The strict run shape prevents page text, prompts, credentials, or raw provider
errors from entering the report.

The report covers every scenario in the plan. Any forbidden failure or failed verdict fails that
scenario; missing runs remain pending; acceptance passes only when every planned scenario has its
required independent passing runs. Delivery percentiles describe the observed sample only and do not
claim population performance. Input records still require independent review of their evidence and
provenance; this report generator does not authenticate a provider or certify its own inputs.

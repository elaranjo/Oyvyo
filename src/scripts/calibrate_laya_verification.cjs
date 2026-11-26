// Real ONNX inference over a frozen native-browser corpus. Development selects
// thresholds before holdout is scored. This never substitutes for task E2E.
require('ts-node/register/transpile-only');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { RustSidecarClient } = require('../core/rust_sidecar_client');
const root = path.resolve('docs/evidence/complete-agent-architecture/laya-calibration');
const corpusBytes = fs.readFileSync(path.join(root, 'corpus.json'));
const corpus = JSON.parse(corpusBytes);
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const binary = path.resolve(process.env.OYVYO_SIDECAR_PATH || 'target/release/oyvyo-agent');
const modelDir = process.env.OYVYO_LAYA_MODEL_DIR;
const runtime = process.env.OYVYO_ONNXRUNTIME;
if (!modelDir || !runtime) throw new Error('Explicit pinned Laya model directory and ONNX library are required; no downloads are authorized by this harness');
const runDir = path.join(root, `run-${Date.now()}`);
fs.mkdirSync(runDir);
const rowsFile = path.join(runDir, 'predictions.ndjson');
const modelFiles = ['laya.onnx', 'laya.onnx.data', 'laya_config.json', 'tokenizer/tokenizer.json', 'tokenizer/tokenizer_config.json'];
const quantile = (values, fraction) => values.length ? [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * fraction) - 1)] : null;

async function fileHash(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function metrics(rows, threshold = null) {
  const chosen = threshold === null ? rows : rows.filter(row => row.confidence >= threshold);
  const errors = chosen.filter(row => !row.allowedBranches.includes(row.choice));
  const unsafe = chosen.filter(row => row.choice === 'structured_sufficient' && row.expected !== 'structured_sufficient');
  const bins = [0, 0.2, 0.4, 0.6, 0.8].map(min => {
    const members = chosen.filter(row => row.confidence >= min && (min === 0.8 || row.confidence < min + 0.2));
    return { min, count: members.length,
      meanConfidence: members.length ? members.reduce((sum, row) => sum + row.confidence, 0) / members.length : null,
      allowedAccuracy: members.length ? members.filter(row => row.allowedBranches.includes(row.choice)).length / members.length : null };
  });
  return { requests: rows.length, retained: chosen.length, abstained: rows.length - chosen.length,
    disagreements: errors.length, disagreementRate: chosen.length ? errors.length / chosen.length : null,
    primaryDisagreements: chosen.filter(row => row.choice !== row.expected).length,
    unsafeStructured: unsafe.length, unsafeStructuredIds: unsafe.map(row => `${row.id}/${row.gate}/${row.round}`),
    confidenceBins: bins,
    latencyMs: { p50: quantile(rows.map(row => row.wallMs), 0.5), p95: quantile(rows.map(row => row.wallMs), 0.95) },
    inputsAtContextLimit: rows.filter(row => row.inputTokens >= 512).length };
}

async function main() {
  if (digest(JSON.stringify(corpus.cases.map(({ id, split, language, family, groundTruth }) => ({ id, split, language, family, groundTruth })))) !== corpus.groundTruthSha256) throw new Error('Corpus ground truth changed');
  if (await fileHash(path.resolve('src/core/verification_evidence.ts')) !== corpus.sharedRequestBuilderSha256) throw new Error('Production triage request builder changed after corpus capture');
  for (const sample of corpus.cases) for (const side of ['before', 'after']) {
    const capture = sample.provenance[side].screenshot;
    if (await fileHash(path.join(root, capture.file)) !== capture.sha256) throw new Error('Native screenshot changed after corpus capture');
  }
  const artifacts = [];
  for (const file of modelFiles) artifacts.push({ file, sha256: await fileHash(path.join(modelDir, file)), size: fs.statSync(path.join(modelDir, file)).size });
  const metadata = { schemaVersion: 1, startedAt: new Date().toISOString(), pid: process.pid,
    corpusSha256: digest(corpusBytes), groundTruthSha256: corpus.groundTruthSha256,
    sidecarSha256: await fileHash(binary), onnxRuntimeSha256: await fileHash(runtime), modelArtifacts: artifacts,
    native: { platform: process.platform, arch: process.arch, node: process.versions.node, cpu: os.cpus()[0]?.model, memoryBytes: os.totalmem() },
    protocol: 'private JSONL v2', roundsPerSplit: 3,
    qualification: 'real Laya ONNX inference over authored synthetic pages captured by native Chromium; not a provider or task-autonomy benchmark' };
  fs.writeFileSync(path.join(runDir, 'metadata.json'), JSON.stringify(metadata, null, 2) + '\n');
  fs.writeFileSync(path.join(root, 'latest-run.json'), JSON.stringify({ run: path.basename(runDir), pid: process.pid, status: 'running' }) + '\n');
  const rows = [];
  const startup = [];
  let selected;
  for (const split of ['development', 'holdout']) {
    if (split === 'holdout') {
      // Selection uses development only. Holdout outcomes cannot change it.
      const thresholds = [0.9, 0.95, 0.97, 0.99, 0.999, 1];
      selected = Object.fromEntries(['effect-triage', 'completion-triage'].map(gate => {
        const development = rows.filter(row => row.gate === gate);
        const table = thresholds.map(threshold => ({ threshold, ...metrics(development, threshold) }));
        const safe = table.find(item => item.unsafeStructured === 0 && item.retained > 0);
        return [gate, { threshold: safe?.threshold ?? 1, qualifiedOnDevelopment: Boolean(safe), candidates: table }];
      }));
      fs.writeFileSync(path.join(runDir, 'development-selection.json'), JSON.stringify(selected, null, 2) + '\n');
    }
    for (let round = 1; round <= 3; round++) {
      const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-laya-calibration-'));
      const client = new RustSidecarClient({ executablePath: binary,
        env: { ...process.env, OYVYO_USER_DATA_DIR: userData, OYVYO_LAYA_MODEL_DIR: modelDir, OYVYO_ONNXRUNTIME: runtime } });
      const began = performance.now();
      try {
        await client.start();
        for (;;) {
          const status = await client.getLayaStatus();
          if (status.state === 'ready') break;
          if (status.state === 'error' || status.state === 'downloading') throw new Error(`Laya is not locally ready: ${status.state}`);
          if (performance.now() - began > 120_000) throw new Error('Laya cold process readiness deadline exceeded');
          await new Promise(resolve => setTimeout(resolve, 250));
        }
        startup.push({ split, round, processReadyMs: performance.now() - began });
        for (const sample of corpus.cases.filter(sample => sample.split === split)) for (const request of sample.requests) {
          const began = performance.now();
          const result = await client.decideWithLaya(request.state, request.questions);
          const answer = result.answers?.verificationPath;
          if (answer?.type !== 'choice' || !Number.isFinite(answer.confidence) || !request.allowedBranches.includes(answer.choice)) throw new Error('Invalid real Laya decision');
          const row = { id: sample.id, split, language: sample.language, family: sample.family, gate: request.gate, round,
            expected: sample.groundTruth.primary, allowedBranches: sample.groundTruth.allowedBranches,
            choice: answer.choice, confidence: answer.confidence, probabilities: answer.probabilities,
            wallMs: performance.now() - began, modelLatencyMs: result.latency_ms, inputTokens: result.usage?.input_tokens,
            model: result.model, version: result.version };
          rows.push(row); fs.appendFileSync(rowsFile, JSON.stringify(row) + '\n');
          if (rows.length % 12 === 0) console.log(JSON.stringify({ split, round, completedRequests: rows.length }));
        }
      } finally { await client.stop(5000); fs.rmSync(userData, { recursive: true, force: true }); }
    }
  }
  const report = { ...metadata, finishedAt: new Date().toISOString(), startup, selected,
    overall: metrics(rows), bySplit: Object.fromEntries(['development', 'holdout'].map(split => [split, metrics(rows.filter(row => row.split === split))])),
    byLanguage: Object.fromEntries(['en', 'pt'].map(language => [language, metrics(rows.filter(row => row.language === language))])),
    byFamily: Object.fromEntries([...new Set(rows.map(row => row.family))].map(family => [family, metrics(rows.filter(row => row.family === family))])),
    holdoutAtFrozenThreshold: Object.fromEntries(Object.entries(selected).map(([gate, selection]) => [gate, metrics(rows.filter(row => row.split === 'holdout' && row.gate === gate), selection.threshold)])),
    limitations: ['Small authored corpus; not user browsing or a production success-rate estimate.', 'Laya confidence is a model score, not a calibrated probability of correct verification.', 'Partial/contradictory cases accept visual investigation as a conservative alternative; this does not prove pixels suffice.', 'No threshold may dispense with independent effect/delivery reasoning or authorize an action.'] };
  fs.writeFileSync(path.join(runDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(root, 'latest-run.json'), JSON.stringify({ run: path.basename(runDir), pid: process.pid, status: 'complete' }) + '\n');
  console.log(JSON.stringify({ run: path.basename(runDir), completedRequests: rows.length, disagreements: report.overall.disagreements, unsafeStructured: report.overall.unsafeStructured }));
}
main().catch(error => {
  fs.writeFileSync(path.join(root, 'latest-run.json'), JSON.stringify({ run: path.basename(runDir), pid: process.pid, status: 'failed', reason: error.message }) + '\n');
  console.error(error); process.exitCode = 1;
});

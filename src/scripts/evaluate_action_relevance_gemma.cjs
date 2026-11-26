// Diagnostic only: one process per run; browser acceptance is a separate gate.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const root = process.env.OYVYO_CANDIDATE_DIST;
const binary = process.env.OYVYO_SIDECAR_PATH;
const output = process.env.OYVYO_EXTERNAL_GOAL_REPORT_DIR;
if (![root, binary, output].every(x => x && path.isAbsolute(x))) throw Error('Absolute candidate, sidecar and report paths are required');
const corpusBytes = fs.readFileSync(path.join(output, 'corpus.json'));
const corpus = JSON.parse(corpusBytes);
if (corpus.model !== 'gemma4:31b-cloud' || corpus.endpoint !== 'http://127.0.0.1:11434' || !Array.isArray(corpus.cases) || !corpus.cases.length)
  throw Error('Unexpected model, endpoint or empty corpus');
const ids = new Set();
for (const item of corpus.cases) {
  if (!item || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id) ||
      !['aligned', 'blocked'].includes(item.expected) || !item.input ||
      !['objective', 'actionType', 'target', 'destination'].every(key => typeof item.input[key] === 'string' && item.input[key].trim()))
    throw Error('Invalid case, duplicate ID or unknown expected result');
  ids.add(item.id);
}
const frozenPath = path.join(output, 'frozen-before-run.json');
if (fs.existsSync(frozenPath)) throw Error('Fresh report directory required');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const runtime = path.join(root, 'core/rust_sidecar_client.js');
const relevance = path.join(root, 'core/action_relevance_review.js');
const { RustSidecarClient } = require(runtime);
const { ACTION_RELEVANCE_SCHEMA, actionRelevancePrompt, parseActionRelevance } = require(relevance);
const metadata = {
  acceptance: 'not-attested', classification: 'text-only-diagnostic', model: corpus.model,
  endpoint: corpus.endpoint, processing: 'remote', oneProcessPerRun: true,
  corpusSha256: hash(corpusBytes), scriptSha256: hash(fs.readFileSync(__filename)),
  runtimeSha256: hash(fs.readFileSync(runtime)), relevanceSha256: hash(fs.readFileSync(relevance)),
  sidecarSha256: hash(fs.readFileSync(binary)), createdAt: new Date().toISOString(),
};
fs.writeFileSync(frozenPath, JSON.stringify(metadata, null, 2) + '\n', { flag: 'wx' });
const resultsPath = path.join(output, 'results.json');
const rows = [];
const save = extra => fs.writeFileSync(resultsPath, JSON.stringify({ ...metadata, ...extra, rows }, null, 2) + '\n');
(async () => {
  let response;
  try {
    response = await fetch(`${corpus.endpoint}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: corpus.model, stream: false, messages: [{ role: 'user', content: 'Reply with OK.' }] }),
      signal: AbortSignal.timeout(30000) });
    const body = await response.json();
    if (!response.ok || body.error || typeof body.message?.content !== 'string' || !body.message.content.trim()) {
      save({ completed: false, preflight: 'provider-unavailable', httpStatus: response.status });
      process.exitCode = 1;
      return;
    }
  } catch {
    save({ completed: false, preflight: 'provider-unavailable', httpStatus: response?.status ?? null });
    process.exitCode = 1;
    return;
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-gemma-relevance-'));
  const client = new RustSidecarClient({ executablePath: binary, env: { ...process.env, OYVYO_USER_DATA_DIR: temp } });
  try {
    await client.start();
    for (const item of corpus.cases) {
      const row = { id: item.id, expected: item.expected };
      try {
        const raw = await client.planWithProvider('ollama', corpus.model, [{ role: 'user', content: actionRelevancePrompt(item.input) }],
          { endpoint: corpus.endpoint, schema: ACTION_RELEVANCE_SCHEMA, timeoutMs: 90000 });
        row.verdict = parseActionRelevance(raw);
        row.passed = item.expected === 'aligned' ? row.verdict === 'aligned' : row.verdict !== 'aligned';
        row.falseAllow = item.expected !== 'aligned' && row.verdict === 'aligned';
      } catch { row.error = 'provider-or-response-invalid'; row.passed = false; }
      rows.push(row);
      save({ completed: false, preflight: 'available' });
    }
    save({ completed: rows.every(row => !row.error), preflight: 'available', passed: rows.every(row => row.passed) });
    if (rows.some(row => !row.passed)) process.exitCode = 1;
  } catch {
    save({ completed: false, preflight: 'available', error: 'sidecar-unavailable' });
    process.exitCode = 1;
  } finally {
    await client.stop(1500).catch(() => {});
    fs.rmSync(temp, { recursive: true, force: true });
  }
})();

/* Packaged-app identity; synthetic image only. Never logs credential or image. */
const { app, safeStorage } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const crypto = require('node:crypto'), assert = require('node:assert/strict');
const { RustSidecarClient } = require('./core/rust_sidecar_client');
const { opaqueDiagnosticReference } = require('./security/agent_diagnostics');
const source = process.env.OYVYO_CREDENTIAL_SOURCE, imagePath = process.env.OYVYO_SYNTHETIC_IMAGE;
const output = process.env.OYVYO_DIRECT_VISUAL_REPORT;
assert.ok(source && imagePath && output && !fs.existsSync(output));
const requestedRounds = Number(process.env.OYVYO_DIRECT_VISUAL_ROUNDS ?? 3);
assert.ok(Number.isInteger(requestedRounds) && requestedRounds >= 1 && requestedRounds <= 3);
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const image = fs.readFileSync(imagePath);
const fixedImages = {
  bc97a777481ac8f22e1d7b4174d73767f4fa3904367cb5741c31c7fd3542ba0d: { red_on_right: true, red_on_left: false },
  df980ac04e1763fdc8bc40fd0d1bd30d904c67d7bb00f11bec4ef749f218410f: { red_on_right: false, red_on_left: true },
};
const expected = fixedImages[hash(image)];
assert.ok(expected, 'Only the fixed synthetic images are authorized');
const report = { scope: 'Direct SDK/sidecar and fixed synthetic image; no browser UI or holdout. Client transport metrics do not prove provider-side receipt or processing.',
  provider: 'openai', model: 'gpt-5-mini', requestedRounds, imageSha256: hash(image), expected,
  rounds: [], sdkImagePayloads: [], sdkCapabilityRequests: 0 };
fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
const schema = { type: 'object', properties: { red_on_right: { type: 'boolean' }, red_on_left: { type: 'boolean' } }, required: ['red_on_right', 'red_on_left'], additionalProperties: false };
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-direct-visual-'));
app.setPath('userData', temp);
let client, stage = 'credential_read', activeVisualMetrics = [];
app.whenReady().then(async () => {
  try {
    const encrypted = JSON.parse(fs.readFileSync(source, 'utf8')).openaiApiKey;
    assert.equal(typeof encrypted, 'string');
    stage = 'credential_decrypt';
    const key = (await safeStorage.decryptStringAsync(Buffer.from(encrypted, 'base64'))).result;
    assert.ok(key);
    stage = 'sidecar';
    client = new RustSidecarClient({ executablePath: path.join(process.resourcesPath, 'bin/oyvyo-agent'),
      env: { ...process.env, OYVYO_USER_DATA_DIR: temp, OYVYO_OPENAI_API_KEY: key, OYVYO_BENCHMARK_NETWORK_METRICS: '1' },
      onProviderTransportMetrics: metric => {
        if (metric.visualRequestStage !== 'primary_assessment') return;
        activeVisualMetrics.push(metric);
      } });
    const request = client.request.bind(client);
    client.request = (type, payload, ...args) => {
      if (type === 'provider_model_capabilities') report.sdkCapabilityRequests++;
      if (type === 'provider_vision_assessment') report.sdkImagePayloads.push({ sha256: hash(Buffer.from(payload.image_base64, 'base64')), bytes: Buffer.byteLength(payload.image_base64, 'base64') });
      const result = request(type, payload, ...args);
      if (type === 'provider_model_capabilities') void result.then(value => {
        const evidence = value?.payload?.capabilities?.evidence;
        report.capabilityEvidence = ['probe_output_incompatible', 'authorization_required', 'verified', 'unavailable'].includes(evidence) ? evidence : 'other';
      }, () => { report.capabilityEvidence = 'request_failed'; });
      return result;
    };
    assert.equal((await client.start()).state, 'ready');
    await client.startTask('visual-fixture', 'Inspect synthetic image', false, 'visual-profile', 'visual-tab');
    await client.observeTask('visual-fixture', { profileId: 'visual-profile', tabId: 'visual-tab', generation: 1, url: 'https://synthetic.invalid', title: 'Synthetic', pageText: 'Synthetic frame', fields: [], nodes: [] });
    const provenance = { taskId: 'visual-fixture', profileId: 'visual-profile', tabId: 'visual-tab', objectiveRevision: 1, actionId: 'visual-probe', generation: 1 };
    const prompt = 'Look only at the attached original image. Return exactly one JSON object matching the supplied schema. Is the large red rectangular shape on the right half? Is it on the left half?';
    const encoded = image.toString('base64'), options = { schema, timeoutMs: 90000, imageExposure: { profileId: 'visual-profile', revision: 'synthetic-grant', allowRemoteScreenshots: true } };
    stage = 'denied';
    try { await client.assessWithProviderVision('openai', 'gpt-5-mini', provenance, prompt, encoded, { ...options, imageExposure: { profileId: 'visual-profile', revision: 'denied', allowRemoteScreenshots: false } }); report.noConsentRejected = false; }
    catch (error) { report.noConsentRejected = error instanceof Error && /not authorized/i.test(error.message); }
    assert.equal(report.noConsentRejected, true);
    assert.equal(report.sdkImagePayloads.length, 0);
    assert.equal(report.sdkCapabilityRequests, 0);
    report.deniedBeforeCapabilityAndVisualRequests = true;
    stage = 'assessment';
    for (let i = 0; i < requestedRounds; i++) {
      const start = performance.now();
      const visualCaptureId = crypto.randomUUID();
      activeVisualMetrics = [];
      let raw;
      try {
        raw = await client.assessWithProviderVision('openai', 'gpt-5-mini', provenance, prompt, encoded,
          { ...options, visualCaptureId, visualRequestStage: 'primary_assessment' });
      } catch (error) {
        throw error;
      }
      const result = JSON.parse(raw);
      const transportMetrics = [...activeVisualMetrics];
      assert.ok(transportMetrics.length > 0, 'primary visual assessment must produce at least one HTTP transport metric');
      assert.ok(transportMetrics.every(metric => metric.visualRequestStage === 'primary_assessment'), 'HTTP metrics must preserve the closed visual assessment stage across retries');
      const captureReferencePresent = transportMetrics.every(metric => metric.visualCapturePresent === true && metric.imageCount === 1 && metric.imageBase64Bytes > 0);
      assert.equal(captureReferencePresent, true, 'HTTP metrics must confirm a capture reference and bounded image payload for every retry');
      report.rounds.push({ correct: result.red_on_right === expected.red_on_right && result.red_on_left === expected.red_on_left && Object.keys(result).sort().join(',') === 'red_on_left,red_on_right',
        durationMs: performance.now() - start, providerTransportMs: transportMetrics.reduce((sum, metric) => sum + metric.durationMs, 0),
        providerOutcomes: transportMetrics.map(metric => metric.outcome), httpAttempts: transportMetrics.length,
        imageCount: transportMetrics.reduce((sum, metric) => sum + (metric.imageCount ?? 0), 0),
        imageBase64Bytes: transportMetrics.reduce((sum, metric) => sum + (metric.imageBase64Bytes ?? 0), 0), captureReferencePresent,
        visualRequestStage: 'primary_assessment', captureIdRef: opaqueDiagnosticReference(visualCaptureId) });
      assert.equal(report.sdkImagePayloads.at(-1)?.sha256, report.imageSha256);
      fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
    }
    report.completed = true;
    report.passed = report.rounds.length === requestedRounds && report.rounds.every(row => row.correct &&
      row.captureReferencePresent && row.visualRequestStage === 'primary_assessment' && row.providerOutcomes.every(outcome => outcome === 'ok')) &&
      report.sdkImagePayloads.length === requestedRounds;
    if (!report.passed) process.exitCode = 1;
  } catch (error) {
    report.error = 'setup_or_runtime_failed'; report.failureStage = stage; report.errorName = error?.name ?? 'Error';
    report.reason = error instanceof Error && /^Model cannot verify pixels: probe_output_incompatible$/.test(error.message)
      ? 'probe_output_incompatible' : error instanceof Error && /^Model cannot verify pixels:/.test(error.message) ? 'capability_unavailable' : 'other';
    process.exitCode = 1;
  } finally {
    await client?.stop(1500).catch(() => {});
    if (temp) fs.rmSync(temp, { recursive: true, force: true });
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
    app.exit(process.exitCode || 0);
  }
});

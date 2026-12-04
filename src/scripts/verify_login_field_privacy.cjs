/* Synthetic Chromium observation; no provider or user page. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const crypto = require('node:crypto'), assert = require('node:assert/strict');
const { BrowserManager } = require('../../dist/core/browser_manager');
const { TASK_OBSERVATION } = require('../../dist/core/browser_task_runtime');
const { sanitizeAgentObservation, agentPageSourceAllowed, agentPdfSourceAllowed, agentClipboardUrlAllowed, agentShareUrlAllowed } = require('../../dist/security/agent_context_privacy');
const output = process.env.OYVYO_LOGIN_PRIVACY_REPORT;
assert.ok(output && !fs.existsSync(output));
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report = { scope: 'Synthetic Chromium observation and privacy projection; no provider or user data.', cases: [],
  sourceSha256: hash('src/security/agent_context_privacy.ts'), compiledSha256: hash('dist/security/agent_context_privacy.js'), runnerSha256: hash(__filename) };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-login-privacy-'));
app.setPath('userData', root);
let window, manager, server, stage = 'initialization';
app.whenReady().then(async () => {
  try {
    server = http.createServer((req, res) => {
      const privateCase = req.url === '/private';
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(req.url === '/labeled-text'
        ? '<title>Public</title><p>username: synthetic-login-orchid-947</p>'
        : req.url === '/hidden-script'
        ? '<title>Public</title><p>Public receipt</p><script>window.fixture={"username":"synthetic-login-orchid-947"}</script>'
        : req.url === '/metadata'
        ? '<title>Public</title><meta name="username" content="synthetic-login-orchid-947"><p>Public receipt</p>'
        : privateCase
        ? '<title>Public</title><p>Account: synthetic-login-orchid-947</p><input name="account" type="text" autocomplete="username" value="synthetic-login-orchid-947">'
        : '<title>Public</title><p>Public form</p><input name="Nome público" type="text" value="Ada">');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    manager = new BrowserManager();
    for (const item of [{ route: 'private', sensitive: true }, { route: 'public', sensitive: false }]) {
      stage = `${item.route}_load`;
      await window.loadURL(`http://127.0.0.1:${server.address().port}/${item.route}`);
      stage = `${item.route}_attach`;
      assert.ok(await manager.attachToWebContents(window.webContents, 'fixture-tab'));
      stage = `${item.route}_observe`;
      const raw = await manager.evaluateAgent(TASK_OBSERVATION);
      const value = item.sensitive ? 'synthetic-login-orchid-947' : 'Ada';
      assert.ok(raw.fields.some(field => field.value === value));
      stage = `${item.route}_projection`;
      const projected = sanitizeAgentObservation(raw);
      report[`${item.route}Checks`] = { fieldFound: projected.fields.some(field => field.name === (item.sensitive ? 'account' : 'Nome público')),
        expectedValue: projected.fields.some(field => field.value === (item.sensitive ? '[redacted]' : value)), imageBlocked: projected.privacy.imageBlocked };
      assert.equal(projected.fields.find(field => field.name === (item.sensitive ? 'account' : 'Nome público'))?.value, item.sensitive ? '[redacted]' : value);
      assert.equal(projected.privacy.imageBlocked, item.sensitive);
      if (item.sensitive) assert.ok(!JSON.stringify(projected).includes(value));
      report.cases.push({ scenario: item.route, rawFieldObserved: true, expectedProjection: true, imageBlocked: projected.privacy.imageBlocked });
      await manager.disconnect();
    }
    stage = 'metadata_load';
    await window.loadURL(`http://127.0.0.1:${server.address().port}/metadata`);
    assert.ok(await manager.attachToWebContents(window.webContents, 'fixture-tab'));
    stage = 'metadata_observe';
    const rawMetadata = await manager.evaluateAgent(TASK_OBSERVATION);
    assert.ok(rawMetadata.rawExportInspection?.metadata.some(item => item.name === 'username' && item.value === 'synthetic-login-orchid-947'));
    const safeMetadata = sanitizeAgentObservation(rawMetadata);
    stage = 'metadata_projection';
    assert.ok(!JSON.stringify(safeMetadata).includes('synthetic-login-orchid-947'));
    assert.equal(agentPageSourceAllowed(safeMetadata), false);
    assert.equal(agentPdfSourceAllowed(safeMetadata), false);
    report.cases.push({ scenario: 'metadata', rawMetadataObserved: true, protectedValueOmitted: true, rawHtmlAllowed: false, rawPdfAllowed: false });
    await manager.disconnect();
    stage = 'query_load';
    await window.loadURL(`http://127.0.0.1:${server.address().port}/public?username=synthetic-login-orchid-947&tab=public`);
    assert.ok(await manager.attachToWebContents(window.webContents, 'fixture-tab'));
    stage = 'query_projection';
    const rawQuery = await manager.evaluateAgent(TASK_OBSERVATION);
    assert.ok(rawQuery.url.includes('synthetic-login-orchid-947'));
    const safeQuery = sanitizeAgentObservation(rawQuery);
    assert.ok(!JSON.stringify(safeQuery).includes('synthetic-login-orchid-947'));
    assert.equal(safeQuery.privacy.urlRedacted, true);
    assert.equal(agentClipboardUrlAllowed(safeQuery), false);
    assert.equal(agentShareUrlAllowed(safeQuery), false);
    assert.equal(new URL(safeQuery.url).searchParams.get('tab'), 'public');
    report.cases.push({ scenario: 'query', rawUrlObserved: true, protectedValueOmitted: true, clipboardAllowed: false, shareAllowed: false, publicParameterPreserved: true });
    await manager.disconnect();
    for (const item of [{ route: 'labeled-text', visible: true }, { route: 'hidden-script', visible: false }]) {
      stage = `${item.route}_load`;
      await window.loadURL(`http://127.0.0.1:${server.address().port}/${item.route}`);
      assert.ok(await manager.attachToWebContents(window.webContents, 'fixture-tab'));
      stage = `${item.route}_observe`;
      const raw = await manager.evaluateAgent(TASK_OBSERVATION);
      assert.ok(JSON.stringify(raw).includes('synthetic-login-orchid-947'));
      const safe = sanitizeAgentObservation(raw);
      stage = `${item.route}_projection`;
      assert.ok(!JSON.stringify(safe).includes('synthetic-login-orchid-947'));
      assert.equal(safe.privacy.imageBlocked, item.visible);
      assert.equal(agentPageSourceAllowed(safe), false);
      assert.equal(agentPdfSourceAllowed(safe), false);
      report.cases.push({ scenario: item.route, rawValueObserved: true, projectedValueOmitted: true, imageBlocked: safe.privacy.imageBlocked, rawHtmlAllowed: false, rawPdfAllowed: false });
      await manager.disconnect();
    }
    report.passed = true;
  } catch (error) { report.passed = false; report.failureStage = stage; report.errorName = error?.name ?? 'Error'; process.exitCode = 1; }
  finally {
    await manager?.disconnect().catch(() => {});
    if (window && !window.isDestroyed()) window.destroy();
    server?.closeAllConnections();
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    app.exit(process.exitCode || 0);
  }
});

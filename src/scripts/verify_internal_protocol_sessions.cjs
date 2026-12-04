/* Synthetic Electron sessions; no user profiles or external network. */
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { internalPageRegistry: registry } = require('../../dist/security/internal_page_registry');
const output = process.env.OYVYO_INTERNAL_PROTOCOL_REPORT;
const defaultAlias = process.env.OYVYO_INTERNAL_DEFAULT_ALIAS === '1';
const globalFirst = process.env.OYVYO_INTERNAL_GLOBAL_FIRST === '1';
assert.ok(!globalFirst || defaultAlias);
assert.ok(output && !fs.existsSync(output));
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report = { scope: 'Synthetic Electron default and isolated profile sessions; no user profiles.', defaultAlias, globalFirst,
  sourceSha256: hash('src/security/internal_page_registry.ts'), compiledSha256: hash('dist/security/internal_page_registry.js'), runnerSha256: hash(__filename), cases: [] };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-internal-sessions-'));
app.setPath('userData', root);
assert.equal(registry.registerPrivilegedSchemes(), true);
registry.registerPage({ id: 'fixture', route: 'fixture', csp: "default-src 'none'", renderHtml: () => '<title>Internal fixture</title><p>Public synthetic content</p>' });
const windows = [];
app.whenReady().then(async () => {
  try {
    const profile = session.fromPartition('internal-synthetic');
    const originalError = console.error, errors = [];
    console.error = (...args) => { errors.push(args); };
    registry.initializeProtocolHandler(profile);
    if (defaultAlias && !globalFirst) registry.initializeProtocolHandler(session.defaultSession);
    registry.initializeProtocolHandler();
    if (defaultAlias && globalFirst) registry.initializeProtocolHandler(session.defaultSession);
    registry.initializeProtocolHandler(profile);
    registry.initializeProtocolHandler();
    console.error = originalError;
    report.registrationErrors = errors.length;
    assert.equal(errors.length, 0);
    for (const item of [{ name: 'profile', partition: 'internal-synthetic' }, { name: 'default', partition: undefined }]) {
      const win = new BrowserWindow({ show: false, webPreferences: { partition: item.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
      windows.push(win);
      await win.loadURL('oyvyo://fixture/');
      const text = await win.webContents.executeJavaScript('document.body.textContent');
      assert.equal(text.trim(), 'Public synthetic content');
      report.cases.push({ session: item.name, loaded: true });
    }
    report.passed = true;
  } catch (error) { report.passed = false; report.errorName = error?.name ?? 'Error'; process.exitCode = 1; }
  finally {
    for (const win of windows) if (!win.isDestroyed()) win.destroy();
    fs.rmSync(root, { recursive: true, force: true });
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    app.exit(process.exitCode || 0);
  }
});

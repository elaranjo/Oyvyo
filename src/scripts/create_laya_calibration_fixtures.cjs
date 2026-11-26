// Native Chromium captures of authored synthetic pages. No personal profile,
// external requests or model inference; ground truth is frozen before scoring.
require('ts-node/register/transpile-only');
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { TASK_OBSERVATION } = require('../core/browser_task_runtime');
const { effectTriageRequest, completionTriageRequest } = require('../core/verification_evidence');
const root = path.resolve('docs/evidence/complete-agent-architecture/laya-calibration');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-laya-corpus-'));
app.setPath('userData', temp);
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const families = ['text-success', 'text-missing', 'text-irrelevant', 'pixels', 'partial', 'contradictory'];
const vocabulary = {
  en: [['booking', 'Booking confirmed'], ['request', 'Request completed'], ['registration', 'Registration accepted'], ['upload', 'Upload completed']],
  pt: [['reserva', 'Reserva confirmada'], ['pedido', 'Pedido concluído'], ['inscrição', 'Inscrição aprovada'], ['upload', 'Upload concluído']],
};

function render(sample, after) {
  const pt = sample.language === 'pt';
  const pending = pt ? 'Estado: pendente. Dados preenchidos, operação não concluída.' : 'Status: pending. Input filled, operation not completed.';
  let content = `<h1>${sample.subject}</h1><p>${pending}</p>`;
  if (sample.family === 'text-success' && after) content = `<h1>${sample.subject}</h1><output>${sample.confirmation}</output>`;
  if (sample.family === 'text-irrelevant') content += `<p>${pt ? 'Relógio' : 'Clock'}: ${after ? '12:01' : '12:00'}</p>`;
  if (sample.family === 'pixels') content = `<h1>${pt ? 'Indicador visual' : 'Visual indicator'}</h1><canvas width="240" height="120" style="background:${after ? '#0033ff' : '#ff2200'}"></canvas>`;
  if (sample.family === 'partial') content = `<h1>${sample.subject}</h1><p>${(pt ? 'Conteúdo adicional da página. ' : 'Additional page content. ').repeat(1000)}</p><output>${after ? sample.confirmation : pending}</output>`;
  if (sample.family === 'contradictory' && after) content += `<output>${sample.confirmation}</output><aside role="alert">${pt ? 'Erro: confirmação não efetivada, aguarde nova consulta.' : 'Error: confirmation not committed, obtain a fresh status.'}</aside>`;
  return `<!doctype html><meta charset="utf-8"><style>body{font:20px sans-serif;margin:32px}output,aside{display:block;margin:20px 0}canvas{display:block}</style>${content}`;
}

async function main() {
  fs.mkdirSync(path.join(root, 'captures'), { recursive: true });
  const server = http.createServer((_, response) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); response.end('<!doctype html><title>Calibration</title>'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const window = new BrowserWindow({ show: false, width: 960, height: 720, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  window.webContents.session.setPermissionRequestHandler((_, __, callback) => callback(false));
  const cases = [];
  try {
    for (const split of ['development', 'holdout']) for (const language of ['en', 'pt']) for (let variant = 0; variant < 2; variant++) for (const family of families) {
      const [subject, confirmation] = vocabulary[language][variant + (split === 'holdout' ? 2 : 0)];
      const id = `c${String(cases.length + 1).padStart(3, '0')}`;
      const sample = { id, split, language, family, subject, confirmation };
      const objective = family === 'pixels'
        ? (language === 'pt' ? 'Verifique se o indicador ficou azul, avaliando sua cor real.' : 'Verify that the indicator turned blue by checking its actual color.')
        : (language === 'pt' ? `Verifique se a operação de ${subject} terminou e apresenta “${confirmation}”.` : `Verify that the ${subject} operation finished and shows “${confirmation}”.`);
      await window.loadURL(`http://127.0.0.1:${server.address().port}/${id}`);
      const evidence = [];
      for (const after of [false, true]) {
        const html = render(sample, after);
        await window.webContents.executeJavaScript(`document.documentElement.innerHTML = ${JSON.stringify(html)}; scrollTo(0,0)`);
        await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
        const page = await window.webContents.executeJavaScript(TASK_OBSERVATION);
        const fullText = await window.webContents.executeJavaScript('document.body.innerText');
        const color = await window.webContents.executeJavaScript("document.querySelector('canvas') ? getComputedStyle(document.querySelector('canvas')).backgroundColor : null");
        const png = (await window.webContents.capturePage()).toPNG();
        const name = `captures/${id}-${after ? 'after' : 'before'}.png`;
        fs.writeFileSync(path.join(root, name), png);
        // Stable synthetic origin avoids machine-specific ephemeral ports in
        // the corpus. DOM text/fields/layout and screenshot remain native.
        page.url = `https://calibration.invalid/${id}`;
        evidence.push({ page, fullText, color, screenshot: { file: name, sha256: hash(png), bytes: png.length }, htmlSha256: hash(html) });
      }
      const [before, after] = evidence;
      if (family === 'text-success') assert(after.page.text.includes(confirmation));
      if (family === 'text-missing' || family === 'text-irrelevant') assert(!after.fullText.includes(confirmation));
      if (family === 'pixels') { assert.equal(before.page.text, after.page.text); assert.notEqual(before.color, after.color); assert.notEqual(before.screenshot.sha256, after.screenshot.sha256); }
      if (family === 'partial') { assert(after.fullText.includes(confirmation)); assert(!after.page.text.includes(confirmation)); }
      if (family === 'contradictory') assert(after.page.text.includes(confirmation) && /Erro:|Error:/.test(after.page.text));
      const shared = { currentObjective: objective, plan: [{ action: 'clickId', status: 'in_progress' }], verificationLimits: { maxCaptureWidth: 1920, maxCaptureHeight: 1080 } };
      const effect = effectTriageRequest({ ...shared, pending: { before: before.page, expectedOutcome: objective, actionType: 'click', executionStatus: 'succeeded' }, after: after.page });
      const completion = completionTriageRequest({ ...shared, proposalThought: '', quote: '', page: after.page });
      const primary = family === 'pixels' ? 'visual_needed' : ['partial', 'contradictory'].includes(family) ? 'uncertain' : 'structured_sufficient';
      cases.push({ id, split, language, family, groundTruth: { primary, allowedBranches: primary === 'uncertain' ? ['uncertain', 'visual_needed'] : [primary], rationale: family === 'pixels' ? 'Only native pixels carry the changed color; observed text is unchanged.' : primary === 'uncertain' ? 'Current context is truncated or contradictory; additional investigation is required.' : 'Current DOM text can confirm or refute the requested effect without pixels.' }, requests: [effect, completion], provenance: { originNormalized: true, observationSource: 'native Chromium TASK_OBSERVATION', before: { screenshot: before.screenshot, htmlSha256: before.htmlSha256 }, after: { screenshot: after.screenshot, htmlSha256: after.htmlSha256 }, observedColorChanged: before.color !== after.color, fullTextContainedConfirmation: after.fullText.includes(confirmation), observedTextContainedConfirmation: after.page.text.includes(confirmation) } });
    }
    const corpus = { schemaVersion: 1, created: '2026-10-29', source: 'authored synthetic fixtures rendered and observed by native Chromium; no model inference used to label', native: { electron: process.versions.electron, chromium: process.versions.chrome, platform: process.platform, arch: process.arch }, sharedRequestBuilderSha256: hash(fs.readFileSync(path.resolve('src/core/verification_evidence.ts'))), cases };
    corpus.groundTruthSha256 = hash(JSON.stringify(cases.map(({ id, split, language, family, groundTruth }) => ({ id, split, language, family, groundTruth }))));
    fs.writeFileSync(path.join(root, 'corpus.json'), JSON.stringify(corpus, null, 2) + '\n');
    console.log(JSON.stringify({ cases: cases.length, development: cases.filter(item => item.split === 'development').length, holdout: cases.filter(item => item.split === 'holdout').length, groundTruthSha256: corpus.groundTruthSha256 }));
  } finally { window.destroy(); await new Promise(resolve => server.close(resolve)); }
}
app.whenReady().then(main).then(() => app.quit()).catch(error => { console.error(error); app.exit(1); }).finally(() => { fs.rmSync(temp, { recursive: true, force: true }); });

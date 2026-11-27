const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {BrowserManager}=require('../../dist/core/browser_manager'),{VisualPerceptionLayer}=require('../../dist/ai/visual_perception');
const out=path.resolve(process.env.OYVYO_CARD_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');const report={acceptance:'not-attested',actualChromium:true,cases:[],hashes:Object.fromEntries([__filename,'src/ai/visual_perception.ts','dist/ai/visual_perception.js'].map(p=>[p,sha(p)]))};fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2));const temp=fs.mkdtempSync(path.join(os.tmpdir(),'aether-card-'));app.setPath('userData',temp);let win,manager;
async function verifyDenseDocument(win, manager) {
  const buttons = Array.from({ length: 144 }, (_, i) => `<button>Cell ${i}</button>`).join('');
  const links = Array.from({ length: 130 }, (_, i) => `<a href="https://example.org/index/${i}">Index entry ${i}</a>`).join('');
  const titles = ['Appendix', 'Measurements', 'References'];
  const chapters = titles.map((title, i) => `<h2><a href="https://example.org/chapters/${i}">${title}</a></h2>`).join('');
  const html = `<style>section{display:grid;grid-template-columns:repeat(16,1fr)}main{margin-top:100vh}nav a{display:block}</style><section>${buttons}</section><main><nav>${links}</nav>${chapters}</main>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const perception = new VisualPerceptionLayer(manager);
  const marks = await perception.markInteractiveElements({ renderMarkers: false, requireCurrent: true, includeDocumentLinks: true });
  const outline = marks.filter(mark => mark.documentLink?.headingLevel);
  assert.equal(marks.length, 120);
  assert(marks.some(mark => mark.tagName === 'button'));
  assert.deepEqual(outline.map(mark => mark.ariaLabel), titles);
  assert(outline.every(mark => mark.documentLink.needsReveal));
  assert.deepEqual(outline.map(mark => mark.documentLink.peerIndex), [1, 2, 3]);
  const chosen = outline[1];
  assert(await perception.revealObservedLink(chosen.id, chosen.observationId));
  assert(await perception.isElementCurrent(chosen.id, 'click', chosen.observationId));
  report.cases.push({ label: 'Dense document retains viewport controls and offscreen chapter links', passed: true });
}

async function verifyDisclosure(win, manager) {
  const html = '<main><details><summary>Appendix B</summary><p>The sample contained eleven fragments.</p></details>' +
    '<button><svg role="img" aria-label="Dismiss panel" width="20" height="20"><circle cx="10" cy="10" r="8"/></svg></button></main>';
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const layer = new VisualPerceptionLayer(manager);
  const options = { renderMarkers: false, requireCurrent: true };
  const before = await layer.markInteractiveElements(options);
  const summary = before.find(mark => mark.tagName === 'summary');
  assert.equal(summary?.ariaExpanded, false);
  assert(before.some(mark => mark.tagName === 'button' && mark.text === 'Dismiss panel'));
  assert(!(await win.webContents.executeJavaScript('document.body.innerText')).includes('eleven fragments'));
  assert(await layer.isElementCurrent(summary.id, 'click', summary.observationId));
  const position = { x: Math.round(summary.center.x), y: Math.round(summary.center.y), button: 'left', clickCount: 1 };
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', ...position });
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', ...position });
  const after = await layer.markInteractiveElements(options);
  assert.equal(after.find(mark => mark.tagName === 'summary')?.ariaExpanded, true);
  assert((await win.webContents.executeJavaScript('document.body.innerText')).includes('eleven fragments'));
  report.cases.push({ label: 'Observed disclosure, verified expansion and icon-only control', passed: true });
}

async function verifyDialogScope(win, manager) {
  const contents = '<button>Read index</button><div style="height:120vh"></div><h2><a href="https://example.org/index">Field notes</a></h2>';
  for (const mode of ['floating', 'scrim', 'native']) {
    const scrim = mode === 'scrim' ? '<div style="position:fixed;inset:0;background:#888"></div>' : '';
    const dialog = mode === 'native' ? '<dialog><button>Continue</button></dialog>' :
      '<div role="dialog" aria-modal="true" style="position:fixed;bottom:0;right:0;background:white"><button>Continue</button></div>';
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(contents + scrim + dialog));
    if (mode === 'native') await win.webContents.executeJavaScript("document.querySelector('dialog').showModal()");
    const marks = await new VisualPerceptionLayer(manager).markInteractiveElements({
      renderMarkers: false, requireCurrent: true, includeDocumentLinks: true
    });
    assert(marks.some(mark => mark.text === 'Continue'));
    assert.equal(marks.some(mark => mark.documentLink && mark.ariaLabel === 'Field notes'), mode === 'floating');
    assert.equal(marks.some(mark => mark.text === 'Read index'), mode === 'floating');
    report.cases.push({ label: 'Document outline with ' + mode + ' dialog', passed: true });
  }
}

(async()=>{try{await app.whenReady();win=new BrowserWindow({show:true,width:800,height:600,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});const html='<!doctype html><style>body{padding:20px}.card{display:block;width:500px;height:55px;margin:12px;background:#eee}.pointer{cursor:pointer}</style><div class="card" aria-label="Inert card">Static content</div><div data-testid="info-card" aria-label="Inert test card">Static information</div><div class="card pointer" aria-label="Pointer card">Clickable card</div><div class="card" role="button" aria-label="Role card">Role card</div><div class="card" onclick="window.fixtureClicked=true" aria-label="Handler card">Handler card</div><button class="card" aria-label="Button card">Button card</button>';await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));manager=new BrowserManager({maxConnectAttempts:1});assert(await manager.attachToWebContents(win.webContents,'cards'));const marks=await new VisualPerceptionLayer(manager).markInteractiveElements({renderMarkers:false,requireCurrent:true});for(const [label,expected] of [['Inert card',false],['Inert test card',false],['Pointer card',true],['Role card',true],['Handler card',true],['Button card',true]]){const found=marks.some(m=>m.ariaLabel===label);report.cases.push({label,expected,found,passed:found===expected})}
await verifyDenseDocument(win, manager);
await verifyDialogScope(win, manager);
await verifyDisclosure(win, manager);
report.passed=report.cases.every(c=>c.passed);if(!report.passed)process.exitCode=1}catch(e){report.error=String(e.stack||e);process.exitCode=1}finally{await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();fs.rmSync(temp,{recursive:true,force:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,cases:report.cases,error:report.error}));app.exit(process.exitCode||0)}})();

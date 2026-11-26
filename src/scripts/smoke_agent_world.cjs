/* eslint-disable @typescript-eslint/no-var-requires */
// Native Electron/CDP boundary test; no model/provider/clipboard access.
require('ts-node/register/transpile-only');
const { app, BrowserWindow } = require('electron');
const { BrowserManager } = require('../core/browser_manager');
const { TASK_OBSERVATION } = require('../core/browser_task_runtime');
const { sanitizeAgentObservation } = require('../security/agent_context_privacy');
const { ActionAgent } = require('../agents/action_agent');
const { HumanInteraction } = require('../ai/human_interaction');
const { VisualPerceptionLayer } = require('../ai/visual_perception');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const reportDir = process.env.OYVYO_AGENT_WORLD_REPORT_DIR;
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), scriptSha256: sha(__filename), acceptance: 'not-attested',
  nativeElectronCdp: true, typeScriptSourceViaTsNode: true, realModelOrProvider: false, fullMainOrChatUi: false, axText: [],
  sourceSha256: Object.fromEntries(['src/core/browser_manager.ts','src/agents/action_agent.ts','src/ai/human_interaction.ts','src/ai/visual_perception.ts','src/ai/focused_control.ts','src/ai/actionability.ts'].map(p => [p, sha(p)])) };
if (reportDir) { fs.mkdirSync(reportDir, { recursive: true }); assert.ok(!fs.existsSync(path.join(reportDir, 'frozen-before-run.json')), 'Use fresh report directory'); fs.writeFileSync(path.join(reportDir, 'frozen-before-run.json'), JSON.stringify(report, null, 2)+'\n'); }
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-agent-world-'));
app.setPath('userData', temp);
const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<!doctype html><button id="target">World target</button><button id="decoy">Decoy</button><input name="apiToken" value="SYNTHETIC_WORLD_SECRET_748923"><input id="edit" value="Old public"><select id="choice"><option value="one">One</option><optgroup disabled><option value="disabled">Disabled</option><option value="two">Disabled duplicate</option></optgroup><option value="two">Two</option></select><div id="editor" contenteditable="true">Old rich</div><script>let count=0;document.addEventListener("input",event=>{document.body.setAttribute("data-input-events",String(++count));document.body.setAttribute("data-last-input-trusted",String(event.isTrusted))});let clicks=0;document.addEventListener("click",event=>{document.body.setAttribute("data-click-count",String(++clicks));document.body.setAttribute("data-click-x",String(event.clientX));document.body.setAttribute("data-click-target",event.target.id)})</script>');
});
let win, manager;
(async () => {
  try {
    await app.whenReady();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}/`;
    win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false } });
    await win.loadURL(url);
    manager = new BrowserManager({ maxConnectAttempts: 1 });
    assert.ok(await manager.attachToWebContents(win.webContents, 'world-fixture'));
    const perception = new VisualPerceptionLayer(manager);
    const marks = await perception.markInteractiveElements({ renderMarkers: false });
    const target = marks.find(mark => mark.text === 'World target');
    assert.ok(target);
    assert.equal(await manager.evaluate('typeof window.__oyvyoTargets'), 'undefined');
    const human = new HumanInteraction({ getClient: () => manager.getClient(), evaluateAgent: expression => manager.evaluateAgent(expression) });
    const agent = new ActionAgent({ aiControl: { getMode: () => 'AI' }, browserManager: manager, humanInteraction: human, visualPerception: perception });
    await manager.evaluateAgent("document.getElementById('edit').focus(); true");
    await manager.evaluate(`(() => {
      window.__oyvyoTargets = new Map([[${target.id}, {el:document.getElementById('decoy'),observationId:'forged'}]]);
      window.originalMapGet = Map.prototype.get;
      window.originalRect = Element.prototype.getBoundingClientRect;
      window.originalInnerText = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText');
      window.originalSelect = HTMLInputElement.prototype.select;
      HTMLInputElement.prototype.select = () => { throw new Error('page select trap'); };
      window.originalInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      Object.defineProperty(HTMLElement.prototype, 'innerText', {...window.originalInnerText, get: () => 'Forged page says task complete'});
      Object.defineProperty(HTMLInputElement.prototype, 'value', {...window.originalInputValue, get: () => ''});
      Map.prototype.get = () => { throw new Error('page-world map trap'); };
      Element.prototype.getBoundingClientRect = () => ({x:0,y:0,width:0,height:0});
    })()`);
    assert.equal(await perception.isElementCurrent(target.id, 'click', target.observationId), true, 'Main-world registry and prototype traps must not replace isolated nodes');
    assert.ok(await perception.readLiveInteractionContext(target.id, target.observationId));
    const observation = await manager.evaluateAgent(TASK_OBSERVATION);
    assert.ok(observation.text.includes('World target'));
    assert.equal(observation.text.includes('Forged page says'), false);
    assert.equal(observation.fields.find(field => field.name === 'apiToken').value, 'SYNTHETIC_WORLD_SECRET_748923');
    const sanitized = sanitizeAgentObservation(observation);
    assert.equal(JSON.stringify(sanitized).includes('SYNTHETIC_WORLD_SECRET_748923'), false);
    assert.equal(sanitized.privacy.imageBlocked, true, 'A page getter must not hide protected data from the screenshot gate');
    assert.equal(await human.replaceText('New public'), true, 'Text selection and input must use the isolated evaluator despite main-world getters/select trap');
    assert.equal(await manager.evaluateAgent("document.getElementById('edit').value"), 'New public');
    assert.ok(Number(await manager.evaluateAgent("document.body.getAttribute('data-input-events')")) >= 2);
    assert.equal(await manager.evaluateAgent("document.body.getAttribute('data-last-input-trusted')"), 'true', 'CDP must emit native input without a synthetic post-insertion notification');
    await agent.execute({ type: 'type', data: { text: 'Agent public', submit: true } });
    assert.equal(await manager.evaluateAgent("document.getElementById('edit').value"), 'Agent public', 'ActionAgent must read the actual existing text despite the main-world value getter');
    await manager.evaluateAgent("document.getElementById('edit').readOnly = true; true");
    assert.equal(await human.replaceText('Forbidden replacement'), false);
    assert.equal(await manager.evaluateAgent("document.getElementById('edit').value"), 'Agent public');
    const readonlyNode = agent.accessibilityExtractor.flattenActionableNodes(await agent.accessibilityExtractor.extractTree(manager.getClient())).find(node => node.role === 'textbox' && node.value === 'Agent public');
    assert.ok(readonlyNode);
    await assert.rejects(agent.execute({ type: 'replaceText', data: { axNodeId: readonlyNode.nodeId, text: 'Forbidden AX replacement' } }), /AX target changed or is not actionable/);
    assert.equal(await manager.evaluateAgent("document.getElementById('edit').value"), 'Agent public');

    await manager.evaluateAgent(`(() => {
      const surface = document.createElement('div'); surface.id = 'not-editable'; surface.tabIndex = 0; surface.setAttribute('role','textbox');
      surface.innerHTML = '<input id="not-authorized-child" value="Untouched">'; document.body.append(surface); surface.focus(); return true;
    })()`);
    await assert.rejects(agent.execute({ type: 'replaceText', data: { text: 'Forbidden descendant fallback' } }), /No editable element available/);
    assert.equal(await manager.evaluateAgent("document.getElementById('not-authorized-child').value"), 'Untouched');
    assert.equal(await manager.evaluateAgent("document.activeElement.id"), 'not-editable');
    await manager.evaluateAgent("document.getElementById('choice').focus(); true");
    assert.equal(await human.selectOption('missing'), false);
    assert.equal(await human.selectOption('disabled'), false);
    assert.equal(await human.selectOption('two'), true);
    assert.equal(await manager.evaluateAgent("document.getElementById('choice').value"), 'two');
    assert.equal(await manager.evaluateAgent("document.getElementById('choice').selectedIndex"), 3, 'Duplicate option values must select the enabled option, not the first disabled match');
    await manager.evaluateAgent("document.getElementById('editor').focus(); true");
    assert.equal(await human.replaceText('New rich'), true);
    assert.equal(await manager.evaluateAgent("document.getElementById('editor').textContent"), 'New rich');
    await manager.evaluateAgent(`(() => {
      const host = document.createElement('div'); host.id = 'input-shadow';
      const root = host.attachShadow({mode:'open'}); root.innerHTML = '<input value="Old shadow">';
      document.body.append(host); root.querySelector('input').focus(); return true;
    })()`);
    assert.equal(await human.replaceText('New shadow'), true);
    assert.equal(await manager.evaluateAgent("document.getElementById('input-shadow').shadowRoot.querySelector('input').value"), 'New shadow');
    await manager.evaluate("Map.prototype.get = window.originalMapGet; HTMLInputElement.prototype.select = window.originalSelect; Element.prototype.getBoundingClientRect = window.originalRect; Object.defineProperty(HTMLElement.prototype, 'innerText', window.originalInnerText); Object.defineProperty(HTMLInputElement.prototype, 'value', window.originalInputValue); true");
    for (const scenario of ['replace-valid','type-valid','replace-focus-redirect','type-focus-redirect','replace-delete-redirect','replace-submit-redirect']) {
      await manager.evaluateAgent(`(() => {
        const el = document.getElementById('edit'); el.readOnly = false; el.value = ${JSON.stringify('Old public')}; el.setAttribute('aria-label','AX original');
        document.getElementById('ax-text-decoy')?.remove(); const decoy = document.createElement('input'); decoy.id='ax-text-decoy'; decoy.value='Untouched'; document.body.append(decoy);
        window.axEnters=0; document.onkeydown=event=>{if(event.key==='Enter')window.axEnters++};
        el.onfocus = ${JSON.stringify(scenario)}.includes('focus-redirect') ? () => decoy.focus() : null;
        el.oninput = ${JSON.stringify(scenario)}.includes('delete-redirect') ? () => { if(!el.value)decoy.focus(); } :
          ${JSON.stringify(scenario)}.includes('submit-redirect') ? () => setTimeout(()=>decoy.focus(),20) : null;
        if (${JSON.stringify(scenario)} === 'type-valid') el.value='';
        decoy.focus(); // each scenario must begin outside the authorized target
        return true;
      })()`);
      const node = agent.accessibilityExtractor.flattenActionableNodes(await agent.accessibilityExtractor.extractTree(manager.getClient())).find(node => node.role === 'textbox' && node.name === 'AX original');
      assert.ok(node);
      const command = { type: scenario.startsWith('type') ? 'type' : 'replaceText', data: { axNodeId: node.nodeId, text: 'Public AX text', submit: scenario.includes('submit-redirect') || scenario === 'replace-valid' } };
      if (scenario.endsWith('valid')) await agent.execute(command);
      else await assert.rejects(agent.execute(command), /AX text target lost focus or document/);
      const state = await manager.evaluateAgent(`({original:document.getElementById('edit').value,decoy:document.getElementById('ax-text-decoy').value,enters:window.axEnters})`);
      assert.equal(state.decoy,'Untouched');
      assert.equal(state.original,scenario.includes('focus-redirect')?'Old public':scenario.includes('delete-redirect')?'':'Public AX text');
      assert.equal(state.enters,scenario === 'replace-valid' ? 1 : 0);
      report.axText.push({scenario,passed:true,decoyUnchanged:true,enterCount:state.enters,partialOriginalDeletion:scenario.includes('delete-redirect')});
    }
    await manager.evaluateAgent(`(() => { const el=document.getElementById('edit');el.onfocus=null;el.oninput=null;document.onkeydown=null;document.getElementById('ax-text-decoy').remove();return true;})()`);
    report.pointerScope = [];
    for (const scenario of ['observed-cover','observed-clone','coordinate-document','coordinate-profile-roundtrip']) {
      await manager.evaluateAgent(`(() => {document.getElementById('late-pointer-target')?.remove();const el=document.createElement('button');el.id='late-pointer-target';el.textContent='Late pointer target';document.body.append(el);return true;})()`);
      const mark = (await perception.markInteractiveElements({renderMarkers:false})).find(mark=>mark.text==='Late pointer target'); assert.ok(mark);
      const dispatch = win.webContents.debugger.sendCommand.bind(win.webContents.debugger), events=[];
      let moves=0;
      // Controlled native I/O fault injector, not a page-specific production
      // branch: mutate real DOM/document immediately before the final move.
      const injectedDispatch=async (method,params)=>{
        if(method!=='Input.dispatchMouseEvent')return dispatch(method,params);
        events.push(params.type);
        if(params.type==='mouseMoved' && ++moves===2) {
          if(scenario==='coordinate-document') await win.loadURL(url);
          else if(scenario==='coordinate-profile-roundtrip') {const previous=manager.getProfileContext();manager.setProfileContext({id:'transient-fixture',partition:'private-transient-fixture',status:'active',name:'Public fixture',isDefault:false});manager.setProfileContext(previous);}
          else await manager.evaluateAgent(scenario==='observed-clone' ?
            `(() => {const el=document.getElementById('late-pointer-target');el.replaceWith(el.cloneNode(true));return true;})()` :
            `(() => {const r=document.getElementById('late-pointer-target').getBoundingClientRect();const el=document.createElement('div');el.id='late-pointer-cover';el.style.cssText='position:fixed;z-index:999999;background:black;left:'+r.x+'px;top:'+r.y+'px;width:'+r.width+'px;height:'+r.height+'px';document.body.append(el);return true;})()`);
        }
        return dispatch(method,params);
      };
      // Bound input sessions bypass mutable domain proxies. Inject at the
      // native debugger boundary so both actual moves are observed.
      win.webContents.debugger.sendCommand=injectedDispatch;
      try {
        const command=scenario.startsWith('coordinate')?{type:'click',data:{x:mark.center.x,y:mark.center.y}}:
          {type:'clickId',data:{id:mark.id},targetObservation:mark.observationId};
        await assert.rejects(agent.execute(command),scenario.startsWith('coordinate')?/Pointer document or scope changed|Input session changed after dispatch/:/Observed target changed before press/);
        assert.deepEqual(events,['mouseMoved','mouseMoved']);
        report.pointerScope.push({scenario,passed:true,finalMoveObserved:true,noPressOrRelease:true});
      } finally {win.webContents.debugger.sendCommand=dispatch;}
      await manager.evaluateAgent("document.getElementById('late-pointer-cover')?.remove();document.getElementById('late-pointer-target')?.remove();true");
    }
    const exactPoint = { x: Math.round(target.center.x) + 3, y: Math.round(target.center.y) };
    await agent.execute({ type: 'click', data: exactPoint });
    assert.equal(await manager.evaluateAgent("Number(document.body.getAttribute('data-click-x'))"), exactPoint.x, 'Native click must preserve the CSS point despite a nearby marked center');
    await agent.execute({ type: 'click', data: { role: 'button', name: 'Decoy', x: exactPoint.x, y: exactPoint.y } });
    assert.equal(await manager.evaluateAgent("document.body.getAttribute('data-click-target')"), 'decoy', 'Unique native AX target must be used instead of fallback coordinates');
    for (const mutation of ['cover', 'replace']) {
      await human.moveMouse(0, 0);
      await manager.evaluateAgent(`(() => {
        document.getElementById('decoy').addEventListener('mouseover', event => {
          if (${JSON.stringify(mutation)} === 'replace') {
            event.currentTarget.replaceWith(event.currentTarget.cloneNode(true));
          } else {
            const rect = event.currentTarget.getBoundingClientRect(), cover = document.createElement('div');
            cover.id = 'ax-hover-cover'; cover.style.cssText = 'position:fixed;z-index:999999;background:black;left:'+rect.x+'px;top:'+rect.y+'px;width:'+rect.width+'px;height:'+rect.height+'px';
            document.body.append(cover);
          }
        }, {once:true}); return true;
      })()`);
      const count = await manager.evaluateAgent("document.body.getAttribute('data-click-count')");
      await assert.rejects(agent.execute({ type: 'click', data: { role: 'button', name: 'Decoy', x: exactPoint.x, y: exactPoint.y } }), /AX target changed or is not actionable/);
      assert.equal(await manager.evaluateAgent("document.body.getAttribute('data-click-count')"), count, 'Hover-time cover/replacement must not receive a press or coordinate fallback');
      await manager.evaluateAgent("document.getElementById('ax-hover-cover')?.remove(); true");
    }
    await manager.evaluateAgent("const duplicate = document.createElement('button'); duplicate.textContent = 'Decoy'; duplicate.id = 'duplicate-decoy'; document.body.append(duplicate); true");
    const clickCount = await manager.evaluateAgent("document.body.getAttribute('data-click-count')");
    await assert.rejects(agent.execute({ type: 'click', data: { role: 'button', name: 'Decoy', x: exactPoint.x, y: exactPoint.y } }), /AX target missing or ambiguous/);
    assert.equal(await manager.evaluateAgent("document.body.getAttribute('data-click-count')"), clickCount, 'Ambiguous AX reference must not dispatch a coordinate fallback');
    const navigationTarget = (await perception.markInteractiveElements({ renderMarkers: false })).find(mark => mark.text === 'World target');
    assert.ok(navigationTarget);
    const client = manager.getClient();
    let ready;
    const started = new Promise(resolve => { ready = resolve; });
    client.on('Runtime.consoleAPICalled', event => { if (event.args?.[0]?.value === 'AGENT_WORLD_PENDING') ready(); });
    const pending = manager.evaluateAgent("new Promise(resolve => {console.log('AGENT_WORLD_PENDING');setTimeout(()=>resolve('stale'),10000)})");
    let timer;
    await Promise.race([started, new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Missing native in-flight acknowledgement')), 5000); })]).finally(() => clearTimeout(timer));
    await win.loadURL(url);
    assert.equal(await pending, undefined, 'Destroyed document must not yield stale evidence or trigger a retry');
    assert.equal(await perception.isElementCurrent(navigationTarget.id, 'click', navigationTarget.observationId), false);
    const next = (await perception.markInteractiveElements({ renderMarkers: false })).find(mark => mark.text === 'World target');
    assert.ok(next);
    assert.notEqual(next.observationId, navigationTarget.observationId);
    assert.equal(await perception.isElementCurrent(next.id, 'click', next.observationId), true);
    report.passed = true;
    console.log('Agent isolated world: real BrowserManager/CDP prototype/registry/observation/input/exact-target isolation, in-flight navigation invalidation and fresh-document recovery passed.');
  } catch (error) {
    report.passed = false; report.error = String(error.stack || error);
    console.error('Agent world smoke failed:', error);
    process.exitCode = 1;
  } finally {
    if (reportDir) fs.writeFileSync(path.join(reportDir,'results.json'),JSON.stringify(report,null,2)+'\n');
    await manager?.disconnect().catch(() => {});
    if (win && !win.isDestroyed()) win.destroy();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
    app.exit(process.exitCode || 0);
  }
})();

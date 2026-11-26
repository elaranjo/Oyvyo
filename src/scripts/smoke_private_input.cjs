/* eslint-disable @typescript-eslint/no-var-requires */
// Actual isolated Chromium/CDP + source TypeScript host + release Rust.
// The loopback planner and text assessments are synthetic; no model inference.
require('ts-node/register/transpile-only');
const { app, BrowserWindow } = require('electron');
const { BrowserManager } = require('../core/browser_manager');
const { runBrowserTask, TASK_OBSERVATION } = require('../core/browser_task_runtime');
const { RustSidecarClient } = require('../core/rust_sidecar_client');
const { AgentPrivateInputs } = require('../security/agent_private_input');
const { VisualPerceptionLayer } = require('../ai/visual_perception');
const { HumanInteraction } = require('../ai/human_interaction');
const { ActionAgent } = require('../agents/action_agent');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-private-input-'));
app.setPath('userData', temp);
const exerciseOperationalCapture = process.env.OYVYO_AUTO_CAPTURE_FIXTURE === '1';
const reservedReferenceSyntaxFixture = process.env.OYVYO_PRIVATE_REFERENCE_FIXTURE === '1';
const secret = reservedReferenceSyntaxFixture ? 'prefix [private-input:v1:' + 'a'.repeat(32) + '] suffix' : 'SYNTHETIC_PRIVATE_DISPATCH_917324';
const scope = { profileId: 'private-fixture-profile', tabId: 'private-fixture-tab' };
const wire = [], providerBodies = [], results = [], publicEvents = [], decisions = [];
const receipt = 'Private field accepted';
let activeReference, plannerRequests = 0, foreignRequests = 0, screenshots = 0, plannerMode = 'fill', subsequentTasks = 0;
let authorizedPosts = 0;
const submissionCases = [];
let authorizedLinks = 0;
const linkCases = [];
const foreign = http.createServer((_req, res) => { foreignRequests++; res.end('Unexpected destination'); });
const page = http.createServer((req, res) => {
  const destination = new URL(req.url ?? '/', 'http://fixture.invalid');
  if (destination.pathname === '/receive-link') {
    if (destination.searchParams.get('q') !== secret) { res.writeHead(400); res.end('Mismatch'); return; }
    authorizedLinks++; res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Public receipt</title><main>Link received</main>'); return;
  }
  if (req.url === '/receive' && req.method === 'POST') {
    let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', () => {
      if (new URLSearchParams(body).get('generic') !== secret) { res.writeHead(400); res.end('Mismatch'); return; }
      authorizedPosts++; res.end('Accepted');
    }); return;
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html><title>Private input fixture</title><form id="form" method="post"><label>Generic entry <input id="entry" name="generic" aria-label="Generic entry"></label><button id="submit">Lookup</button></form><a id="private-link" href="/public">Continue link</a><output id="receipt">Awaiting input</output><p id="text-echo"></p><canvas id="echo" width="500" height="60"></canvas><script>
    window.inputEvents=0;window.trustedInput=false;window.enterEvents=[];
    for(const type of ['keydown','keypress','keyup'])document.addEventListener(type,event=>{if(event.key==='Enter')window.enterEvents.push({type:event.type,trusted:event.isTrusted})});
    document.getElementById('entry').addEventListener('input',event=>{window.inputEvents++;window.trustedInput=event.isTrusted;document.getElementById('receipt').textContent='${receipt}';document.getElementById('text-echo').textContent=event.target.value;document.getElementById('echo').getContext('2d').fillText(event.target.value,5,30)});
    document.getElementById('form').addEventListener('submit',async event=>{event.preventDefault();const response=await fetch('/receive',{method:'POST',body:new URLSearchParams(new FormData(event.target))});if(response.ok)document.getElementById('receipt').textContent='Form sent'});
  </script>`);
});
const planner = http.createServer((req, res) => {
  let body = '';
  req.setEncoding('utf8'); req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    try {
      assert.equal(req.url, '/api/chat'); assert.equal(body.includes(secret), false);
      providerBodies.push(body);
      const payload = JSON.parse(body), prompt = payload.messages.at(-1).content;
      assert.equal(payload.messages.some(message => message.images?.length), false);
      const controls = JSON.parse(prompt.split('\nCURRENT CONTROLS (prioritized by overlap with the task):\n')[1]?.split('\nRECENT ACTION HISTORY:\n')[0] ?? '""');
      const target = controls.match(/\[(\d+)\] (?:input|textbox) "Generic entry"/);
      assert.ok(target, 'Planner must use a current structured control');
      plannerRequests++; assert.ok(plannerRequests <= 10, 'Bound the deterministic fixture');
      res.writeHead(200, { 'content-type': 'application/json' });
      const submit = plannerMode.startsWith('submit');
      const link = plannerMode === 'link' ? controls.match(/\[(\d+)\] (?:a|link) "Continue link"/) : null;
      if (plannerMode === 'link') assert.ok(link);
      const button = submit ? controls.match(/\[(\d+)\] button "Lookup"/) : null;
      if (submit) assert.ok(button);
      const action = link ? { action_type: 'click', target_id: Number(link[1]), x: null, y: null, value: null,
        thought: 'The requested public link receipt becomes visible.', effect_dependency: 'independent' } : submit ? { action_type: plannerMode === 'submit-click' ? 'click' : 'key', target_id: plannerMode === 'submit-click' ? Number(button[1]) : null,
        x: null, y: null, value: plannerMode === 'submit-click' ? null : 'Enter', thought: 'The requested public form receipt becomes visible.', effect_dependency: 'independent' } : plannerMode === 'read' ? { action_type: 'finish', target_id: null, x: null, y: null, value: receipt,
        thought: 'The requested public receipt is visible in the current observation.' } : {
        action_type: 'type', target_id: Number(target[1]), x: null, y: null,
        value: activeReference, thought: 'Fill the requested private field; verify its public receipt.', effect_dependency: 'independent' };
      res.end(JSON.stringify({ message: { content: JSON.stringify(action) } }));
    } catch (error) { console.error('Synthetic private planner fixture:', error.message); res.writeHead(500); res.end(JSON.stringify({ error: error.message })); }
  });
});
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let win, manager, sidecar;
const contexts = [];
(async () => {
  try {
    await app.whenReady(); await listen(foreign); await listen(page); await listen(planner);
    const url = `http://127.0.0.1:${page.address().port}/`;
    const executablePath = process.env.OYVYO_SIDECAR_PATH;
    assert.ok(executablePath && path.isAbsolute(executablePath), 'Require an explicit native candidate');
    sidecar = new RustSidecarClient({ executablePath, env: { ...process.env, OYVYO_USER_DATA_DIR: temp, OYVYO_MODELS_DIR: path.join(temp, 'absent-models') } });
    assert.ok((await sidecar.start()).capabilities.includes('agent.private-input.v1'));
    const request = sidecar.request.bind(sidecar);
    sidecar.request = (type, payload, ...rest) => { wire.push({ type, payload: payload === undefined ? null : JSON.parse(JSON.stringify(payload)) }); return request(type, payload, ...rest); };
    const next = sidecar.nextTaskAction.bind(sidecar);
    sidecar.nextTaskAction = async (...args) => { const value = await next(...args); decisions.push(value); return value; };
    win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false } });
    await win.loadURL(url);
    manager = new BrowserManager({ maxConnectAttempts: 1 });
    assert.ok(await manager.attachToWebContents(win.webContents, scope.tabId));
    // This fixture supplies logical scope; it does not exercise main's registry.
    manager.getCurrentProfileId = () => scope.profileId;
    manager.captureScreenshot = async () => { screenshots++; throw new Error('Image exposure is not authorized'); };
    const perception = new VisualPerceptionLayer(manager);
    const human = new HumanInteraction({ getClient: () => manager.getClient(), evaluateAgent: expression => manager.evaluateAgent(expression) });
    const agent = new ActionAgent({ aiControl: { getMode: () => 'AI' }, browserManager: manager, humanInteraction: human, visualPerception: perception });
    const reasoning = { listModels: async () => [], generate: async () => ({ response: '' }), chat: async request => {
      assert.equal(JSON.stringify(request).includes(secret), false); publicEvents.push(request);
      const prompt = request.messages[0].content;
      if (prompt.includes('TASK COMPLETION ASSESSMENT')) {
        const current = JSON.parse(prompt.match(/CURRENT PAGE \(reference page_after\): (.*)/)?.[1] ?? '{}');
        const expectedReceipt = plannerMode === 'link' ? 'Link received' : plannerMode.startsWith('submit') ? 'Form sent' : receipt;
        const complete = current.text?.includes(expectedReceipt) === true;
        return { response: JSON.stringify({answer:(complete)?{schema_version:1,text:('Synthetic reviewer checks the actual public receipt.')}:null, status: complete ? 'complete' : 'pending', completed: complete, quote: complete ? expectedReceipt : null,
          confidence: 0.99, evidence: ['page_after'], explanation: 'Synthetic reviewer checks the actual public receipt.',
          next_requirement: complete ? null : { kind: 'action', missing_delivery: 'The public input receipt is absent.', next_step: 'Fill the authorized private field.' } }) };
      }
      return { response: JSON.stringify({ effect: 'confirmed', impact: 'nonblocking', evidence: ['before_page', 'after_page'], uncertainty: null }) };
    } };
    for (const mode of ['approved', 'denied', 'foreign-destination']) {
      plannerMode = 'fill';
      await win.loadURL(url); perception.invalidateObservation();
      if (mode === 'foreign-destination') await manager.evaluateAgent(`document.getElementById('form').action=${JSON.stringify(`http://127.0.0.1:${foreign.address().port}/receive`)};true`);
      const inputs = new AgentPrivateInputs({ ...scope, url }); contexts.push(inputs);
      inputs.watchDestruction(win.webContents, () => inputs.clear());
      const prepared = inputs.prepare(`Preencha senha="${secret}" no campo Generic entry e confirme o recibo público.`);
      activeReference = prepared.instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)[0];
      const approvals = [], startDecisions = decisions.length, startWire = wire.length;
      const taskOptions = { ...(exerciseOperationalCapture ? { taskStorage: { kind: 'private', profile_id: scope.profileId, partition: 'private:page-actions' }, operationalCheckpoints: { isCurrent: owner => owner.profileId === scope.profileId && owner.tabId === scope.tabId && !win.webContents.isDestroyed() } } : {}), browserScope: scope, instruction: prepared.instruction, privateInputs: inputs,
        getImageExposurePolicy: () => ({ profileId: scope.profileId, revision: 'private-fixture-no-image', allowRemoteScreenshots: false }),
        reasoning, sidecar, planner: { provider: 'ollama', endpoint: `http://127.0.0.1:${planner.address().port}` }, actionPlannerModel: 'private-fixture',
        permissionRules: [{ decision: 'allow', reason: 'Synthetic generic allow must not bypass private consent' }], maxSteps: 2,
        deps: { actionAgent: agent, browserManager: manager, navigationTimeoutMs: 0,
          decisionGate: { evaluate: async ({ gate }) => ({ applied: true, effectiveBranch: gate === 'intent-route' ? 'DirectLocalAction' : gate === 'pre-execution' ? 'ready' : 'structured_sufficient' }) },
          requestApproval: async (command, context, metadata) => { approvals.push({ command, context, metadata: { risk: metadata.risk } }); return { approved: mode !== 'denied' }; },
          log: event => publicEvents.push(event), progress: event => publicEvents.push(event) } };
      const result = await runBrowserTask(taskOptions);
      results.push({ mode, result, approvals });
      assert.equal(approvals.length, 1, `${mode}: exactly one consent prompt; result=${JSON.stringify(result)}`);
      assert.equal(JSON.stringify(approvals).includes(secret), false);
      assert.ok(JSON.stringify(approvals).includes('[dado privado: senha #1]'));
      const action = decisions.slice(startDecisions).find(decision => decision.action);
      assert.equal(action.risk, 'sensitive'); assert.equal(action.permission, 'ask', 'Generic allow cannot bypass private consent');
      const field = await manager.evaluate("({value:document.getElementById('entry').value,count:window.inputEvents,trusted:window.trustedInput})");
      if (mode === 'approved') {
        assert.equal(result.success, true, result.reply); assert.equal(field.value, secret); assert.equal(field.count, 1); assert.equal(field.trusted, true);
        const recorded = wire.slice(startWire).find(entry => entry.type === 'agent_action_result');
        assert.ok(recorded, 'The real native operation must be acknowledged');
        assert.equal(recorded.payload.action.value, activeReference, 'Native result retains the original opaque action');
        // A page can retain text/values/pixels after the original task ends.
        // Another task must redact them without inheriting delivery authority.
        inputs.clear();
        const subsequent = new AgentPrivateInputs({ ...scope, url }); contexts.push(subsequent);
        subsequent.watchDestruction(win.webContents, () => subsequent.clear());
        const raw = await manager.evaluateAgent(TASK_OBSERVATION);
        assert.ok(JSON.stringify(raw).includes(secret), 'The browser fixture must still contain the private value');
        assert.equal(subsequent.hasValues, false, 'Only redaction is inherited, never execution values');
        const safe = subsequent.sanitizeObservation(raw);
        assert.equal(JSON.stringify(safe).includes(secret), false); assert.equal(safe.privacy.imageBlocked, true);
        plannerMode = 'read';
        const nextResult = await runBrowserTask({ ...taskOptions, privateInputs: subsequent,
          instruction: 'Confira o recibo público Private field accepted, sem preencher nem enviar outros dados.' });
        assert.equal(nextResult.success, true, nextResult.reply);
        assert.equal(nextResult.execution.length, 0); subsequentTasks++;
        publicEvents.push(nextResult);
        subsequent.clear();
        for (const activation of ['click', 'enter']) for (const approved of [false, true]) {
          plannerMode = `submit-${activation}`;
          await manager.evaluateAgent("document.getElementById('receipt').textContent='Awaiting submission';document.getElementById('entry').focus();true");
          const protectedInputs = new AgentPrivateInputs({ ...scope, url }); contexts.push(protectedInputs);
          protectedInputs.watchDestruction(win.webContents, () => protectedInputs.clear());
          const beforePosts = authorizedPosts, beforeWire = wire.length, beforeDecisions = decisions.length;
          const requests = [];
          const submitted = await runBrowserTask({ ...taskOptions, privateInputs: protectedInputs,
            instruction: 'Envie o formulário para a origem atual e confira o recibo Form sent.',
            deps: { ...taskOptions.deps, requestApproval: async (command, context, metadata) => {
              requests.push({ command, context, risk: metadata.risk }); return { approved };
            } } });
          assert.equal(requests.length, 1); assert.equal(requests[0].risk, 'sensitive');
          assert.equal(requests[0].context.transferPurpose, 'form_submission');
          assert.equal(requests[0].context.destinationOrigin, new URL(url).origin);
          assert.ok(wire.slice(beforeWire).some(entry => entry.type === 'agent_observe' && entry.payload.protected_data === true));
          const selected = decisions.slice(beforeDecisions).find(decision => decision.action);
          assert.equal(selected.risk, 'sensitive'); assert.equal(selected.permission, 'ask');
          assert.equal(submitted.success, approved, `${submitted.reply}; activation=${activation}; posts=${authorizedPosts - beforePosts}; keys=${JSON.stringify(await manager.evaluate('window.enterEvents'))}`);
          assert.equal(authorizedPosts - beforePosts, approved ? 1 : 0);
          assert.equal(submitted.execution.length, approved ? 1 : 0);
          if (activation === 'enter' && approved) {
            const keys = await manager.evaluate('window.enterEvents');
            assert.deepEqual(keys.map(event => event.type), ['keydown', 'keypress', 'keyup']);
            assert.ok(keys.every(event => event.trusted));
          }
          publicEvents.push(requests, submitted); submissionCases.push({ activation, approved, requestsReceived: authorizedPosts - beforePosts });
          protectedInputs.clear();
        }
        const imageGuard = new AgentPrivateInputs({ ...scope, url }); contexts.push(imageGuard);
        imageGuard.watchDestruction(win.webContents, () => imageGuard.clear());
        await manager.evaluateAgent("document.getElementById('entry').value='';true");
        assert.equal(imageGuard.sanitizeObservation(await manager.evaluateAgent(TASK_OBSERVATION)).privacy.imageBlocked, true);
        imageGuard.clear();
        await manager.evaluateAgent(`document.getElementById('private-link').href=${JSON.stringify(`${url}receive-link?q=${encodeURIComponent(secret)}`)};true`);
        for (const approved of [false, true]) {
          plannerMode = 'link';
          const linkInputs = new AgentPrivateInputs({ ...scope, url }); contexts.push(linkInputs);
          linkInputs.watchDestruction(win.webContents, () => linkInputs.clear());
          const beforeLinks = authorizedLinks, beforeDecisions = decisions.length;
          const requests = [];
          const linked = await runBrowserTask({ ...taskOptions, privateInputs: linkInputs,
            instruction: 'Abra o link Continue link e confira o recibo Link received.',
            deps: { ...taskOptions.deps, requestApproval: async (command, context, metadata) => {
              requests.push({ command, context, risk: metadata.risk }); return { approved };
            } } });
          assert.equal(requests.length, 1); assert.equal(requests[0].risk, 'sensitive');
          assert.equal(requests[0].context.transferPurpose, 'link'); assert.equal(requests[0].context.destinationOrigin, new URL(url).origin);
          const selected = decisions.slice(beforeDecisions).find(decision => decision.action);
          assert.equal(selected.risk, 'sensitive'); assert.equal(selected.permission, 'ask');
          assert.equal(linked.success, approved, linked.reply);
          assert.equal(authorizedLinks - beforeLinks, approved ? 1 : 0);
          assert.equal(linked.execution.length, approved ? 1 : 0);
          publicEvents.push(requests, linked); linkCases.push({ approved, requestsReceived: authorizedLinks - beforeLinks });
          linkInputs.clear();
        }
      } else {
        assert.equal(result.success, false); assert.equal(field.value, ''); assert.equal(field.count, 0);
        assert.equal(wire.slice(startWire).some(entry => entry.type === 'agent_action_result'), false);
      }
      inputs.clear();
    }
    assert.equal(screenshots, 0); assert.equal(foreignRequests, 0);
    assert.equal(JSON.stringify([wire, providerBodies, publicEvents, results, decisions]).includes(secret), false, 'No raw value may enter public/native/model channels');
    const report = { schemaVersion: 1, passed: true, automaticOperationalCapture: exerciseOperationalCapture, livePrivateRegistry: true, physicalOwnerGuardFixture: true, syntheticPlannerAndAssessments: true, actualChromiumCdpRust: true,
      sourceHost: true, mainChatRegistryExercised: false, modelInference: false, reservedReferenceSyntaxFixture, modes: results.map(({ mode, result }) => ({ mode, success: result.success })),
      nativeConsentDecisions: decisions.filter(decision => decision.action && decision.permission === 'ask').map(decision => ({ risk: decision.risk, permission: decision.permission })),
      screenshots, foreignRequests, plannerRequests, opaqueValueRetainedInNativeReceipt: true, trustedInputEvents: 1,
      privateValueAbsentFromPublicChannels: true, physicalViewRemainsImageBlocked: true,
      subsequentTasks, retainedFieldAndTextEchoRedactedAcrossTasks: true, executionAuthorityNotInherited: true,
      submissionCases, authorizedPosts, trustedEnterKeypress: true,
      linkCases, authorizedLinks,
      candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(executablePath)).digest('hex') };
    if (process.env.OYVYO_PRIVATE_INPUT_REPORT) fs.writeFileSync(process.env.OYVYO_PRIVATE_INPUT_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } catch (error) {
    console.error('Private input native smoke failed:', error);
    console.error(JSON.stringify({ decisionCount: decisions.length, eventCount: publicEvents.length, requests: wire.map(entry => entry.type) }));
    process.exitCode = 1;
  }
  finally {
    contexts.forEach(context => context.clear()); await sidecar?.stop(); await manager?.disconnect().catch(() => {});
    if (win && !win.isDestroyed()) win.destroy();
    await Promise.all([foreign, page, planner].map(server => new Promise(resolve => server.close(resolve))));
    fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})();

/* eslint-disable @typescript-eslint/no-var-requires */
// Actual isolated Chromium/CDP + source TypeScript host + release Rust.
// The loopback planner and text assessments are synthetic; no model inference.
require('ts-node/register/transpile-only');
const { app, BrowserWindow } = require('electron');
const { BrowserManager } = require('../core/browser_manager');
const { runBrowserTask, readCurrentPageForChat, TASK_OBSERVATION } = require('../core/browser_task_runtime');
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
const imageConsentFixture = process.env.OYVYO_PRIVATE_IMAGE_CONSENT === '1';
const visualEscalationFixture = process.env.OYVYO_PRIVATE_VISUAL_ESCALATION === '1';
const reservedReferenceSyntaxFixture = process.env.OYVYO_PRIVATE_REFERENCE_FIXTURE === '1';
const shortPrivateFixture = process.env.OYVYO_SHORT_PRIVATE_INPUT === '1';
const shortEncodedEcho = process.env.OYVYO_SHORT_ENCODED_ECHO === '1';
const loginFixture = process.env.OYVYO_PRIVATE_LOGIN_FIXTURE === '1';
const reservationRaceFixture = process.env.OYVYO_PRIVATE_RESERVATION_RACE === '1';
const raceSafeAlternative = process.env.OYVYO_PRIVATE_RACE_SAFE_ALTERNATIVE === '1';
const raceLink = process.env.OYVYO_PRIVATE_RACE_LINK === '1';
const raceForm = process.env.OYVYO_PRIVATE_RACE_FORM === '1';
const raceEnter = process.env.OYVYO_PRIVATE_RACE_ENTER === '1';
const raceDuringPlanning = process.env.OYVYO_PRIVATE_RACE_PLANNING === '1';
const raceDuringAcquisition = process.env.OYVYO_PRIVATE_RACE_ACQUISITION === '1';
const raceDuringNativeBaseline = process.env.OYVYO_PRIVATE_RACE_NATIVE_BASELINE === '1';
const raceProperty = process.env.OYVYO_PRIVATE_RACE_PROPERTY === '1';
const raceEncodedProperty = process.env.OYVYO_PRIVATE_RACE_ENCODED_PROPERTY === '1';
assert.ok(!reservationRaceFixture || exerciseOperationalCapture);
assert.ok(!visualEscalationFixture || imageConsentFixture);
assert.ok(!raceSafeAlternative || reservationRaceFixture);
assert.ok(!raceLink || reservationRaceFixture && !raceSafeAlternative);
assert.ok(!raceForm || reservationRaceFixture && !raceSafeAlternative && !raceLink);
assert.ok(!raceEnter || raceForm);
assert.ok(!raceDuringPlanning || raceLink || raceForm);
assert.ok(!raceDuringAcquisition || raceLink && !raceDuringPlanning);
assert.ok(!raceDuringNativeBaseline || raceLink && !raceDuringPlanning && !raceDuringAcquisition);
assert.ok(!raceProperty || raceLink && !raceDuringPlanning && !raceDuringAcquisition && !raceDuringNativeBaseline);
assert.ok(!raceEncodedProperty || raceProperty);
const raceSecret = raceEncodedProperty ? 'Synthetic&ReservationPrivate9573' : 'SyntheticReservationPrivate9573';
assert.ok(!shortPrivateFixture || !reservedReferenceSyntaxFixture);
assert.ok(!shortEncodedEcho || shortPrivateFixture);
const secret = shortPrivateFixture ? 'Z9' : reservedReferenceSyntaxFixture ? 'prefix [private-input:v1:' + 'a'.repeat(32) + '] suffix' : 'SYNTHETIC_PRIVATE_DISPATCH_917324';
const encodedShortSecret = shortPrivateFixture ? Buffer.from(secret).toString('base64').replace(/=+$/, '') : '';
const scope = { profileId: 'private-fixture-profile', tabId: 'private-fixture-tab' };
const wire = [], providerBodies = [], results = [], publicEvents = [], decisions = [];
const receipt = 'Private field accepted';
let activeReference, plannerRequests = 0, plannerFixtureErrors = 0, foreignRequests = 0, screenshots = 0, plannerMode = 'fill', subsequentTasks = 0;
let authorizedPosts = 0;
let visualEscalationResult;
let raceDestination, raceSafeDestination, raceHits = 0, safeRaceHits = 0, racePlannerSteps = 0, racePlanningSawSyntheticValue = false, raceMissingControlFallbacks = 0;
const submissionCases = [];
let authorizedLinks = 0;
const linkCases = [];
const foreign = http.createServer((_req, res) => { foreignRequests++; res.end('Unexpected destination'); });
const page = http.createServer((req, res) => {
  const destination = new URL(req.url ?? '/', 'http://fixture.invalid');
  if (destination.pathname === '/reservation-receiver') { raceHits++; res.end('Unexpected'); return; }
  if (destination.pathname === '/safe-receiver') { safeRaceHits++; res.writeHead(200,{'content-type':'text/html'});res.end('<title>Public destination</title><p>Public destination opened</p>');return; }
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
    window.inputEvents=0;window.trustedInput=false;window.enterEvents=[];window.submitEvents=0;
    for(const type of ['keydown','keypress','keyup'])document.addEventListener(type,event=>{if(event.key==='Enter')window.enterEvents.push({type:event.type,trusted:event.isTrusted})});
    document.getElementById('entry').addEventListener('input',event=>{window.inputEvents++;window.trustedInput=event.isTrusted;document.getElementById('receipt').textContent='${receipt}';document.getElementById('text-echo').textContent=event.target.value${shortEncodedEcho ? `+' encodedEcho${encodedShortSecret}Suffix'` : ''};document.getElementById('echo').getContext('2d').fillText(event.target.value,5,30)});
    document.getElementById('form').addEventListener('submit',async event=>{window.submitEvents++;event.preventDefault();const response=await fetch('/receive',{method:'POST',body:new URLSearchParams(new FormData(event.target))});if(response.ok)document.getElementById('receipt').textContent='Form sent'});
  </script>`);
});
const planner = http.createServer((req, res) => {
  let body = '';
  req.setEncoding('utf8'); req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    try {
      assert.equal(req.url, '/api/chat'); assert.equal(body.includes(secret), false); if(['race-link','race-form'].includes(plannerMode))racePlanningSawSyntheticValue ||= body.includes(raceSecret);else assert.equal(body.includes(raceSecret), false);
      providerBodies.push(body);
      const payload = JSON.parse(body), prompt = payload.messages.at(-1).content;
      assert.equal(payload.messages.some(message => message.images?.length), false);
      if (prompt.startsWith('ASSISTANCE ELIGIBILITY REVIEW.')) {
        const data = JSON.parse(prompt.split('\nDATA: ')[1]);
        const review = { schema_version: 1, task_id: data.task_id, profile_id: data.profile_id, tab_id: data.tab_id,
          objective_revision: data.objective_revision, generation: data.generation, observation_fingerprint: data.observation_fingerprint,
          verdict: 'uncertain', dependency: null, quote: null, question: null, next_action: null,
          explanation: 'The synthetic reviewer cannot establish a human dependency or an independent safe action.' };
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: { content: JSON.stringify(review) } })); return;
      }
      const controls = JSON.parse(prompt.split('\nCURRENT CONTROLS (in observation order; order is a control index, not a page ranking):\n')[1]?.split('\n')[0] ?? '""');
      const target = controls.match(/\[(\d+)\] (?:input|textbox) "Generic entry"/);
      if (plannerMode === 'fill') assert.ok(target, 'Planner must use a current structured control');
      plannerRequests++; assert.ok(plannerRequests <= (raceDuringPlanning ? 20 : raceSafeAlternative ? 12 : shortEncodedEcho ? 12 : 10), 'Bound the deterministic fixture');
      const submit = plannerMode.startsWith('submit') || plannerMode === 'race-form';
      const link = ['link','race-link'].includes(plannerMode) ? controls.match(/\[(\d+)\] (?:a|link) "Continue link"/) : null;
      if (['link','race-link'].includes(plannerMode) && !link) {
        console.error('Synthetic link observation:', JSON.stringify({ hasLabel: controls.includes('Continue link'),
          indexedControls: (controls.match(/\[\d+\]/g) || []).length,
          hasControlsHeader: prompt.includes('CURRENT CONTROLS (in observation order; order is a control index, not a page ranking):'),
          hasCompletionHeader: prompt.includes('TASK COMPLETION ASSESSMENT'),
          hasReviewHeader: prompt.includes('COMPLETION REVIEW'),
          hasRecoveryHeader: prompt.includes('RECOVERY'),
          schemaKeys: Object.keys(payload.format?.properties || {}).filter(key => ['decision','diagnosis','reason','action','action_type','verdict','kind','next_step','hypothesis','schema_version'].includes(key)),
          assistanceReview: prompt.startsWith('ASSISTANCE ELIGIBILITY REVIEW.') }));
        assert.ok(link, 'Planner must use a current observed link');
      }
      const button = submit ? controls.match(/\[(\d+)\] button "Lookup"/) : null;
      if (submit && !button && !(plannerMode==='race-form'&&raceDuringPlanning)) assert.ok(button);
      if (submit && !button) raceMissingControlFallbacks++;
      const submitClick = plannerMode==='submit-click' || plannerMode==='race-form'&&!raceEnter;
      const action = submit && !button ? { action_type:'finish',target_id:null,x:null,y:null,value:'Awaiting input',thought:'The visible status still requires review.',effect_dependency:'independent' } : plannerMode === 'race-navigation' ? { action_type: 'navigate', target_id: null, x: null, y: null, value: raceSafeAlternative && racePlannerSteps++ > 0 ? raceSafeDestination : raceDestination,
        thought: 'Open the requested public page.', effect_dependency: 'independent' } : link ? { action_type: 'open_link', target_id: null, x: null, y: null, value: { candidates: [Number(link[1])], order: 'document', position: 1 },
        thought: 'The requested public link receipt becomes visible.', effect_dependency: 'independent' } : submit ? { action_type: submitClick ? 'click' : 'key', target_id: submitClick ? Number(button[1]) : null,
        x: null, y: null, value: submitClick ? null : 'Enter', thought: 'The requested public form receipt becomes visible.', effect_dependency: 'independent' } : plannerMode === 'read' ? { action_type: 'finish', target_id: null, x: null, y: null, value: receipt,
        thought: 'The requested public receipt is visible in the current observation.' } : {
        action_type: 'type', target_id: Number(target[1]), x: null, y: null,
        value: activeReference, thought: 'Fill the requested private field; verify its public receipt.', effect_dependency: 'independent' };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: { content: JSON.stringify(action) } }));
    } catch (error) { plannerFixtureErrors++;console.error('Synthetic private planner fixture:', error.message); res.writeHead(500); res.end(JSON.stringify({ error: error.message })); }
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
    // Supply the real manager's profile context rather than overriding only its
    // getter: the current transport guard checks the context independently.
    manager.setProfileContext({ id: scope.profileId, partition: 'private:page-actions', status: 'active', isDefault: false, name: 'Synthetic private fixture' });
    assert.equal(manager.isAgentScopeCurrent(scope), true, 'The attached synthetic task scope must be current');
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
      const prepared = inputs.prepare(`Preencha ${loginFixture ? 'username' : 'senha'}="${secret}" no campo Generic entry e confirme o recibo público.`);
      activeReference = prepared.instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)[0];
      const approvals = [], startDecisions = decisions.length, startWire = wire.length;
      const taskOptions = { ...(exerciseOperationalCapture ? { taskStorage: { kind: 'private', profile_id: scope.profileId, partition: 'private:page-actions' }, operationalCheckpoints: { isCurrent: owner => owner.profileId === scope.profileId && owner.tabId === scope.tabId && !win.webContents.isDestroyed() } } : {}), browserScope: scope, instruction: prepared.instruction, privateInputs: inputs,
        getImageExposurePolicy: () => ({ profileId: scope.profileId, revision: imageConsentFixture ? 'private-fixture-image-grant' : 'private-fixture-no-image', allowRemoteScreenshots: imageConsentFixture }),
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
      assert.ok(JSON.stringify(approvals).includes(`[dado privado: ${loginFixture ? 'username' : 'senha'} #1]`));
      const action = decisions.slice(startDecisions).find(decision => decision.action);
      assert.equal(action.risk, 'sensitive'); assert.equal(action.permission, 'ask', 'Generic allow cannot bypass private consent');
      const field = await manager.evaluate("({value:document.getElementById('entry').value,count:window.inputEvents,trusted:window.trustedInput})");
      if (mode === 'approved') {
        assert.equal(result.success, true, result.reply); assert.equal(field.value, secret); assert.equal(field.count, 1); assert.equal(field.trusted, true);
        if (shortEncodedEcho) {
          const limited = wire.slice(startWire).find(entry => entry.type === 'agent_observe' && entry.payload.content?.limitations?.includes('text_limit'));
          assert.ok(limited, 'The collision fallback must declare a partial read');
          assert.equal(limited.payload.content.document_sha256, crypto.createHash('sha256').update(limited.payload.page_text).digest('hex'));
          assert.ok(limited.payload.nodes.some(node => node.node_id?.startsWith('agent-element-v1:')));
          assert.ok(limited.payload.content.window, 'Keep the window used to validate target identity');
          assert.equal(limited.payload.content.structure, undefined);
        }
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
        if (shortEncodedEcho) {
          const wholePage = await readCurrentPageForChat(manager, subsequent, 'Read the entire synthetic fixture',
            { isCurrent: () => !win.webContents.isDestroyed(), timeoutMs: 5000 }, true);
          assert.ok(wholePage); assert.ok(wholePage.content?.limitations.includes('text_limit'));
          assert.ok(wholePage.text.length < safe.text.length, 'The whole-source path must not silently restore the discarded suffix');
          assert.equal(wholePage.content.document_sha256, crypto.createHash('sha256').update(wholePage.text).digest('hex'));
          assert.equal(wholePage.text.includes(secret), false); assert.equal(wholePage.text.includes(encodedShortSecret), false);
          plannerMode = 'read';
          const fullReadInputs = new AgentPrivateInputs({ ...scope, url }); contexts.push(fullReadInputs);
          fullReadInputs.watchDestruction(win.webContents, () => fullReadInputs.clear());
          const fullReadWireStart = wire.length;
          const fullRead = await runBrowserTask({ ...taskOptions, privateInputs: fullReadInputs, reasoningSource: 'external_reasoning', wholeSource: true,
            instruction: 'Leia a fonte inteira e confirme o recibo público Private field accepted.', maxSteps: 1, globalActionBudget: 1 });
          assert.equal(fullRead.success, false, 'A partial capture must not satisfy a whole-source task');
          const fullAssessments = wire.slice(fullReadWireStart).filter(entry => entry.type === 'agent_completion_assessment');
          assert.ok(fullAssessments.length); assert.ok(fullAssessments.every(entry => entry.payload.assessment.completed === false));
          assert.equal(fullRead.execution.length, 0); publicEvents.push(fullRead); fullReadInputs.clear();
        }
        plannerMode = 'read';
        const nextResult = await runBrowserTask({ ...taskOptions, privateInputs: subsequent,
          instruction: 'Confira o recibo público Private field accepted, sem preencher nem enviar outros dados.' });
        assert.equal(nextResult.success, true, nextResult.reply);
        assert.equal(nextResult.execution.length, 0); subsequentTasks++;
        publicEvents.push(nextResult);
        subsequent.clear();
        if (visualEscalationFixture) {
          plannerMode = 'submit-click';
          const guarded = new AgentPrivateInputs({ ...scope, url }); contexts.push(guarded);
          guarded.watchDestruction(win.webContents, () => guarded.clear());
          const originalPlan = sidecar.planWithProvider, originalVision = sidecar.assessWithProviderVision;
          let visionCalls = 0;
          const uncertain = JSON.stringify({ effect: 'uncertain', impact: 'uncertain', evidence: ['before_page', 'after_page'], uncertainty: 'Synthetic visual escalation.' });
          const eventsBefore = publicEvents.length, capturesBefore = screenshots;
          sidecar.planWithProvider = async () => uncertain;
          sidecar.assessWithProviderVision = async () => { visionCalls++; throw new Error('Unexpected visual provider call'); };
          try {
            const visualReasoning = { ...reasoning, chat: async request => {
              const prompt = request.messages[0].content;
              if (prompt.includes('Classify the evidence needed')) return { response: JSON.stringify({ path: 'pixels_needed' }) };
              if (prompt.includes('TASK COMPLETION ASSESSMENT')) return reasoning.chat(request);
              return { response: uncertain };
            } };
            await runBrowserTask({ ...taskOptions, privateInputs: guarded, reasoning: visualReasoning,
              instruction: 'Envie o formulário para a origem atual e confira o recibo Form sent.', maxSteps: 1, globalActionBudget: 1 });
            const escalated = publicEvents.slice(eventsBefore).some(event => event.event === 'verification-evidence-escalated' && event.phase === 'effect');
            assert.equal(escalated, true, 'The real runtime must request visual escalation');
            assert.equal(screenshots - capturesBefore, 0); assert.equal(visionCalls, 0);
            visualEscalationResult = { escalated, screenshots: 0, visualProviderCalls: visionCalls };
          } finally { sidecar.planWithProvider = originalPlan; sidecar.assessWithProviderVision = originalVision; guarded.clear(); }
        }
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
    let raceResult;
    if (reservationRaceFixture) {
      plannerMode=raceLink?'race-link':raceForm?'race-form':'race-navigation'; await win.loadURL(url); perception.invalidateObservation();
      const inputs=new AgentPrivateInputs({...scope,url});contexts.push(inputs);inputs.watchDestruction(win.webContents,()=>inputs.clear());
      if(raceProperty)inputs.prepare(`senha="${raceSecret}"`);
      raceDestination=`${url}reservation-receiver?q=${raceSecret}`;
      raceSafeDestination=`${url}safe-receiver`;
      if(raceLink)await manager.evaluateAgent(`document.getElementById('private-link').href=${JSON.stringify(raceDestination)};true`);
      if(raceForm)await manager.evaluateAgent(`document.getElementById('form').action=${JSON.stringify(raceDestination)};${raceEnter?"document.getElementById('entry').focus();":''}true`);
      const originalWrite=sidecar.writeTaskCheckpoint.bind(sidecar),originalExecute=agent.execute.bind(agent),originalDiscard=sidecar.discardTaskAction.bind(sidecar),originalNext=sidecar.nextTaskAction.bind(sidecar),originalMark=perception.markInteractiveElements.bind(perception),originalEvaluate=manager.evaluateAgent.bind(manager);
      if(raceDuringNativeBaseline){const status=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sidecar),'status').get;Object.defineProperty(sidecar,'status',{configurable:true,get(){const actual=status.call(this);return {...actual,capabilities:[...actual.capabilities,'agent.typed-effect-expectation.v1']};}});}
      let learned=false,marked=false,executorCalls=0,discardAcks=0,learnedWireIndex=0,deniedApprovals=0;const beforeWire=wire.length,discardReason=raceLink||raceForm?'Action destination became protected':'Navigation destination contains protected data';
      const learn=()=>{inputs.sanitizeObservation({url,title:'',text:'',fields:[{name:'apiToken',value:raceSecret}]});learned=true;learnedWireIndex=wire.length;};
      if(raceProperty){learned=true;learnedWireIndex=beforeWire;perception.markInteractiveElements=async (...args)=>{const result=await originalMark(...args);assert.ok(result.length);const key=raceEncodedProperty?encodeURIComponent(encodeURIComponent(raceSecret)):raceSecret;return result.map((item,index)=>index?item:{...item,interactionContext:{...item.interactionContext,[key]:'public'}});};}
      sidecar.writeTaskCheckpoint=async (...args)=>{const result=await originalWrite(...args);if(!raceDuringPlanning&&!raceDuringAcquisition&&!raceDuringNativeBaseline&&!raceProperty&&args[3]?.dispatchActionId&&!learned)learn();return result;};
      sidecar.nextTaskAction=async (...args)=>{const result=await originalNext(...args);if(raceDuringPlanning&&!learned&&result.kind==='action')learn();return result;};
      if(raceDuringAcquisition){perception.markInteractiveElements=async (...args)=>{const result=await originalMark(...args);marked=true;return result;};manager.evaluateAgent=async (...args)=>{if(marked&&!learned&&args[0]===TASK_OBSERVATION)learn();return originalEvaluate(...args);};}
      const nativeTools=raceDuringNativeBaseline?{readTaskZoomBaseline:()=>{if(!learned)learn();return undefined;},getTaskToolExecutionCapabilities:()=>({schemaVersion:1,capabilities:[]}),executeTaskTool:async()=>{throw new Error('Unexpected native execution');},observeTaskTool:async()=>undefined}:undefined;
      const raceScope=raceDuringNativeBaseline?{...scope,windowId:`window-${win.id}`}:scope;
      sidecar.discardTaskAction=async (...args)=>{const result=await originalDiscard(...args);if(args[3]===discardReason)discardAcks++;return result;};
      agent.execute=async (...args)=>{executorCalls++;if(raceSafeAlternative)assert.equal(args[0]?.data?.url,raceSafeDestination);return originalExecute(...args);};
      try {
        const result=await runBrowserTask({browserScope:raceScope,instruction:'Open a public page.',privateInputs:inputs,...(nativeTools?{nativeTools}:{}),
          taskStorage:{kind:'private',profile_id:scope.profileId,partition:'private:page-actions'},operationalCheckpoints:{isCurrent:owner=>owner.profileId===scope.profileId&&owner.tabId===scope.tabId&&!win.webContents.isDestroyed()},
          getImageExposurePolicy:()=>({profileId:scope.profileId,revision:'fixture-no-image',allowRemoteScreenshots:false}),
          reasoning,sidecar,planner:{provider:'ollama',endpoint:`http://127.0.0.1:${planner.address().port}`},actionPlannerModel:'private-fixture',maxSteps:raceSafeAlternative?2:1,globalActionBudget:raceSafeAlternative?2:1,
          deps:{actionAgent:agent,browserManager:manager,navigationTimeoutMs:0,decisionGate:{evaluate:async({gate})=>({applied:true,effectiveBranch:gate==='intent-route'?'DirectLocalAction':gate==='pre-execution'?'ready':'structured_sufficient'})},requestApproval:async()=>{if(raceDuringAcquisition||raceDuringNativeBaseline||raceProperty)deniedApprovals++;return {approved:!raceDuringAcquisition&&!raceDuringNativeBaseline&&!raceProperty};},log:event=>publicEvents.push(event),progress:event=>publicEvents.push(event)}});
        assert.equal(learned,true);assert.equal(executorCalls,raceSafeAlternative?1:0);assert.equal(raceHits,0);assert.equal(safeRaceHits,raceSafeAlternative?1:0);assert.equal(result.success,false);
        const formEvents=raceForm?await manager.evaluate('({submissions:window.submitEvents,enterEvents:window.enterEvents.length})'):undefined;
        if(formEvents){assert.equal(formEvents.submissions,0);assert.equal(formEvents.enterEvents,0);}
        const actionResults=wire.slice(beforeWire).filter(entry=>entry.type==='agent_action_result');assert.equal(actionResults.length,raceSafeAlternative?1:0);
        if(raceSafeAlternative){assert.equal(racePlannerSteps,2);assert.equal(actionResults[0].payload.action.value,raceSafeDestination);}
        const discarded=wire.slice(beforeWire).filter(entry=>entry.type==='agent_discard_action'&&entry.payload.reason===discardReason);
        if(!raceDuringAcquisition&&!raceDuringNativeBaseline&&!raceProperty){assert.equal(discarded.length,1);assert.equal(discardAcks,1);}else {assert.equal(JSON.stringify(wire.slice(beforeWire)).includes(raceSecret),false);assert.equal(racePlanningSawSyntheticValue,false);if(raceDuringNativeBaseline){const observations=wire.slice(beforeWire).filter(entry=>entry.type==='agent_observe');assert.equal(observations.length,1);assert.match(JSON.stringify(observations[0]).toLowerCase(),/%5bredacted%5d|\[redacted\]/);}if(raceProperty){assert.equal(wire.slice(beforeWire).filter(entry=>entry.type==='agent_observe').length,0);assert.equal(result.mode,'suspended');}}
        assert.equal(JSON.stringify(wire.slice(learnedWireIndex)).includes(raceSecret),false);
        if(!raceLink&&!raceForm)assert.equal(JSON.stringify([wire.slice(beforeWire),publicEvents,providerBodies]).includes(raceSecret),false);
        raceResult={learnedDuringReservation:!raceDuringPlanning&&!raceDuringAcquisition&&!raceDuringNativeBaseline&&!raceProperty,learnedDuringPlanning:raceDuringPlanning,learnedDuringAcquisition:raceDuringAcquisition,learnedDuringNativeBaseline:raceDuringNativeBaseline,protectedPropertyFixture:raceProperty,encodedPropertyFixture:raceEncodedProperty,typedCapabilityFixture:raceDuringNativeBaseline,executorCalls,receiverRequests:raceHits,safeReceiverRequests:safeRaceHits,outcome:result.mode,actionResults:actionResults.length,discardAcknowledged:discardAcks===1,deniedApprovals,safeAlternativeFixture:raceSafeAlternative,linkFixture:raceLink,formFixture:raceForm,formEnterFixture:raceEnter,...(formEvents?{formEvents}:{}),preClassificationPlannerSawSyntheticValue:racePlanningSawSyntheticValue,postClassificationRequestsExcludeSyntheticValue:true,raceMissingControlFallbacks,...(raceSafeAlternative?{racePlannerSteps,safeActionResultBound:true}:{})};
      } finally {if(raceDuringNativeBaseline)delete sidecar.status;sidecar.writeTaskCheckpoint=originalWrite;sidecar.discardTaskAction=originalDiscard;sidecar.nextTaskAction=originalNext;perception.markInteractiveElements=originalMark;manager.evaluateAgent=originalEvaluate;agent.execute=originalExecute;inputs.clear();}
    }
    assert.equal(screenshots, 0); assert.equal(foreignRequests, 0);assert.equal(plannerFixtureErrors,0);
    assert.equal(JSON.stringify([wire, providerBodies, publicEvents, results, decisions]).includes(secret), false, 'No raw value may enter public/native/model channels');
    if (shortPrivateFixture) assert.equal(JSON.stringify([wire, providerBodies, publicEvents, results, decisions]).includes(encodedShortSecret), false, 'No encoded short value may enter public/native/model channels');
    const report = { schemaVersion: 1, passed: true, automaticOperationalCapture: exerciseOperationalCapture, livePrivateRegistry: true, physicalOwnerGuardFixture: true, syntheticPlannerAndAssessments: true, actualChromiumCdpRust: true,
      sourceHost: true, mainChatRegistryExercised: false, modelInference: false, reservedReferenceSyntaxFixture, shortPrivateFixture, shortEncodedEcho, loginFixture, modes: results.map(({ mode, result }) => ({ mode, success: result.success })),
      nativeConsentDecisions: decisions.filter(decision => decision.action && decision.permission === 'ask').map(decision => ({ risk: decision.risk, permission: decision.permission })),
      screenshots, remoteScreenshotConsentGranted: imageConsentFixture, foreignRequests, plannerRequests, plannerFixtureErrors, opaqueValueRetainedInNativeReceipt: true, trustedInputEvents: 1,
      privateValueAbsentFromPublicChannels: true, physicalViewRemainsImageBlocked: true,
      ...(shortPrivateFixture ? { encodedShortEchoAbsentFromPublicChannels: true } : {}),
      ...(shortEncodedEcho ? { wholeSourceReportsPartialCapture: true, discardedSuffixNotRestored: true, wholeSourceTaskDidNotClaimSuccess: true } : {}),
      ...(visualEscalationResult ? { protectedVisualEscalation: visualEscalationResult } : {}),
      subsequentTasks, retainedFieldAndTextEchoRedactedAcrossTasks: true, executionAuthorityNotInherited: true,
      submissionCases, authorizedPosts, trustedEnterKeypress: true,
      linkCases, authorizedLinks, ...(raceResult?{reservationRace:raceResult}:{}),
      sourceSha256:Object.fromEntries([__filename,path.resolve(__dirname,'../core/browser_task_runtime.ts'),path.resolve(__dirname,'../security/agent_private_input.ts'),path.resolve(__dirname,'../security/agent_context_privacy.ts')].map(file=>[path.relative(process.cwd(),file),crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')])),
      candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(executablePath)).digest('hex') };
    if (process.env.OYVYO_PRIVATE_INPUT_REPORT) fs.writeFileSync(process.env.OYVYO_PRIVATE_INPUT_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } catch (error) {
    console.error('Private input native smoke failed:', error);
    console.error(JSON.stringify({ decisionCount: decisions.length, eventCount: publicEvents.length, requests: wire.map(entry => entry.type),
      diagnosticEvents: publicEvents.map(event => ({ event: event.event, phase: event.phase, stage: event.stage, reasonCode: event.reasonCode, errorName: event.errorName,
        ...(event.event === 'rust-recovery-decision' && ['assistance_proposal','unproven_human_dependency','review_unavailable','malformed_decision','action_json_invalid','action_envelope_invalid','action_kind_invalid','action_effect_invalid','finish_shape_invalid','help_shape_invalid','native_command_invalid','alternative_basis_unavailable','empty_decision','invalid_finish','invalid_enqueue','missing_effect_dependency','repeated_action','model_error','provider_error','external_planning_requested'].includes(event.reason) ? { reason: event.reason } : {}) })) }));
    process.exitCode = 1;
  }
  finally {
    contexts.forEach(context => context.clear()); await sidecar?.stop(); await manager?.disconnect().catch(() => {});
    if (win && !win.isDestroyed()) win.destroy();
    await Promise.all([foreign, page, planner].map(server => new Promise(resolve => server.close(resolve))));
    fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})();

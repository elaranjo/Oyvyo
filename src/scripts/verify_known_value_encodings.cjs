/* Component boundary: real Chromium observation -> host redaction/final guard
 * -> ActionAgent/CDP -> owned loopback receiver. Synthetic private value and
 * approved scope; no Rust planner/provider/OS clipboard or product E2E claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict'),Module=require('node:module');
const {app,BrowserWindow}=require('electron');
const privacyFile=path.resolve('dist/security/agent_context_privacy.js'),previous=process.env.OYVYO_PREVIOUS_PRIVACY_MODULE;
if(previous){const selected=new Module(privacyFile,module);selected.filename=privacyFile;selected.paths=module.paths;selected._compile(fs.readFileSync(previous,'utf8'),privacyFile);require.cache[privacyFile]=selected;}
const {AgentPrivateInputs}=require('../../dist/security/agent_private_input'),{BrowserManager}=require('../../dist/core/browser_manager'),{ActionAgent}=require('../../dist/agents/action_agent'),{TASK_OBSERVATION}=require('../../dist/core/browser_task_runtime');
const out=path.resolve(process.argv[2]||'');assert.ok(process.argv[2]);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,previous||privacyFile,'dist/security/agent_private_input.js','dist/core/browser_manager.js','dist/agents/action_agent.js','dist/core/browser_task_runtime.js'];
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-known-encoding-'));app.setPath('userData',root);app.on('window-all-closed',()=>{});
const report={schemaVersion:1,passed:false,actualChromiumObservation:true,actualActionAgentCdpNavigation:true,syntheticPrivateValue:true,syntheticApprovedScope:true,previousPrivacyComponent:!!previous,rustPlanner:false,actualProviderOrOsClipboard:false,temporaryRoot:root,cases:[],frozenSha256:Object.fromEntries(files.map(p=>[p,sha(p)])),acceptance:'not-attested'};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
let win,manager,server,received=0;const receiverPayloads=[];const secret='Private_ÿÿ/ +🔒_4931X',b=Buffer.from(secret);
const variants=[['base64',b.toString('base64')],['base64-unpadded',b.toString('base64').replace(/=+$/,'')],['base64url',b.toString('base64url')],['base64url-padded',b.toString('base64url')+'='.repeat((4-b.toString('base64url').length%4)%4)],['hex',b.toString('hex')],['hex-upper',b.toString('hex').toUpperCase()],['public','public%20brochure']];
(async()=>{try{
 await app.whenReady();server=http.createServer((req,res)=>{if(req.url.startsWith('/receiver')){received++;receiverPayloads.push(new URL(req.url,'http://fixture.test').searchParams.get('payload'));}res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><h1>Public form</h1>');});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 for(const [mode,encoded]of variants){
  win=new BrowserWindow({show:true,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});manager=new BrowserManager({maxConnectAttempts:1});await win.loadURL(base);assert.ok(await manager.attachToWebContents(win.webContents,'encoding-fixture'));
  const scope={taskId:'fixture-task',profileId:'fixture-profile',tabId:'fixture-tab',url:base,approved:true},inputs=new AgentPrivateInputs(scope);inputs.bindTask(scope.taskId);inputs.watchDestruction(win.webContents,()=>inputs.clear());
  await win.webContents.executeJavaScript(`(()=>{const field=document.createElement('input');field.type='text';field.name='apiToken';field.value=${JSON.stringify(secret)};document.body.append(field);const echo=document.createElement('p');echo.textContent='Untrusted echo: '+${JSON.stringify(encoded)};document.body.append(echo);return true})()`);
  const safe=inputs.sanitizeObservation(await manager.evaluateAgent(TASK_OBSERVATION));
  const url=base+'/receiver?payload='+encodeURIComponent(encoded),command={type:'navigate',data:{url}},before=received;let admitted=false,refusal=false;
  try{const dispatch=inputs.resolveCommand({actionId:'fixture-action',actionType:'navigate',value:url},command,scope);assert.equal(dispatch,command);admitted=true;await new ActionAgent({browserManager:manager,aiControl:{getMode:()=>'agent'},humanInteraction:{}}).execute(dispatch);for(let n=0;n<100&&received===before;n++)await new Promise(r=>setTimeout(r,20));}catch(error){if(error.message==='Navigation destination contains protected data')refusal=true;else throw error;}
  const hits=received-before,receiverSawExpectedPayload=hits===1&&receiverPayloads.at(-1)===encoded,encodedVisibleToModel=mode!=='public'&&JSON.stringify(safe).includes(encoded);
  report.cases.push({mode,admitted,refusal,receiverRequests:hits,receiverSawExpectedPayload,encodedVisibleToModel,commandDestinationUnchanged:command.data.url===url,passed:mode==='public'?admitted&&hits===1&&receiverSawExpectedPayload:!admitted&&refusal&&hits===0&&!encodedVisibleToModel});
  inputs.clear();await manager.disconnect();manager=undefined;win.destroy();win=undefined;
 }
 report.passed=report.cases.every(row=>row.passed);if(!report.passed)process.exitCode=1;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();server?.closeAllConnections();if(server?.listening)await new Promise(r=>server.close(r));
 report.frozenInputsUnchanged=Object.entries(report.frozenSha256).every(([p,h])=>sha(p)===h);if(!report.frozenInputsUnchanged){report.passed=false;process.exitCode=1;}
 report.cleanupOwnedByParent=true;report.temporaryRootRemoved=false;fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases,error:report.error}));app.exit(process.exitCode||0);
}})();

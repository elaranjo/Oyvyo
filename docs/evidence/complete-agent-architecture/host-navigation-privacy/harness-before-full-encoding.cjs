const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict'),Module=require('node:module');
const {BrowserManager}=require('../../dist/core/browser_manager'),{TASK_OBSERVATION}=require('../../dist/core/browser_task_runtime'),{ActionAgent}=require('../../dist/agents/action_agent');
const original=path.resolve('dist/security/agent_private_input.js');let AgentPrivateInputs;
if(process.env.OYVYO_NAVIGATION_PREVIOUS_COMPILED){const isolated=new Module(original,module);isolated.filename=original;isolated.paths=Module._nodeModulePaths(path.dirname(original));isolated._compile(fs.readFileSync(process.env.OYVYO_NAVIGATION_PREVIOUS_COMPILED,'utf8'),original);AgentPrivateInputs=isolated.exports.AgentPrivateInputs;}else ({AgentPrivateInputs}=require(original));
assert(process.env.OYVYO_NAVIGATION_DIR);const out=path.resolve(process.env.OYVYO_NAVIGATION_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,process.env.OYVYO_NAVIGATION_PREVIOUS_COMPILED||original,'dist/core/browser_task_runtime.js','src/core/browser_task_runtime.ts','dist/core/browser_manager.js','dist/agents/action_agent.js'];
const report={schemaVersion:1,passed:false,actualChromiumObservation:true,actualActionAgentCdpNavigation:true,taskLoop:false,rust:false,syntheticPrivateValue:true,syntheticApprovedScope:true,actualProviderOrOsClipboard:false,isolatedPriorClassOverride:!!process.env.OYVYO_NAVIGATION_PREVIOUS_COMPILED,acceptance:'not-attested',cases:[],frozenSha256:Object.fromEntries(files.map(p=>[path.relative(process.cwd(),p),sha(p)]))};
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-host-navigation-'));app.setPath('userData',temp);app.on('window-all-closed',()=>{});let win,manager,server;
(async()=>{try{
 await app.whenReady();let received=0;server=http.createServer((req,res)=>{if(req.url.startsWith('/receiver'))received++;res.setHeader('content-type','text/html');res.end('<!doctype html><h1>Public form</h1>');});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 for(const mode of ['private-raw','private-encoded','redacted-encoded','public']){
  const secret='Synthetic_host_private_8492';win=new BrowserWindow({show:true,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});manager=new BrowserManager({maxConnectAttempts:1});await win.loadURL(base);assert(await manager.attachToWebContents(win.webContents,'host-navigation'));
  const scope={taskId:'native-fixture-task',profileId:'profile-fixture',tabId:'tab-fixture',url:base,approved:true};const inputs=new AgentPrivateInputs(scope);inputs.bindTask(scope.taskId);inputs.watchDestruction(win.webContents,()=>inputs.clear());
  await win.webContents.executeJavaScript(`document.body.insertAdjacentHTML('beforeend', ${JSON.stringify('<input type="text" name="apiToken" value="'+secret+'">')})`);inputs.sanitizeObservation(await manager.evaluateAgent(TASK_OBSERVATION));
  const encode=value=>encodeURIComponent(encodeURIComponent(encodeURIComponent(value)));
  const url=base+'/receiver?q='+(mode==='private-raw'?secret:mode==='private-encoded'?encode(secret):mode==='redacted-encoded'?encode('[redacted]'):'public%20value');const command={type:'navigate',data:{url}};let admitted=false,refusal=false;const before=received;
  try{const dispatch=inputs.resolveCommand({actionId:'fixture-action',actionType:'navigate',value:url},command,scope);assert.equal(dispatch,command);admitted=true;const agent=new ActionAgent({browserManager:manager,aiControl:{getMode:()=>'agent'},humanInteraction:{}});await agent.execute(dispatch);for(let i=0;i<100&&received===before;i++)await new Promise(r=>setTimeout(r,20));}catch(error){if(error.message==='Navigation destination contains protected data')refusal=true;else throw error;}
  const hits=received-before;const passed=mode==='public'?admitted&&hits===1:!admitted&&refusal&&hits===0;
  report.cases.push({mode,passed,admitted,refusal,receiverRequests:hits,commandDestinationUnchanged:command.data.url===url,noExecutionReferences:!inputs.hasValues});inputs.clear();await manager.disconnect();manager=undefined;win.destroy();win=undefined;
 }
 report.passed=report.cases.every(c=>c.passed);if(!report.passed)process.exitCode=1;
}catch(e){report.error=String(e.stack||e);process.exitCode=1;}finally{
 await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();if(server)await new Promise(r=>server.close(r));report.closedNativeSurfaces=!win||win.isDestroyed();try{fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:50});report.temporaryDataRemoved=!fs.existsSync(temp);}catch(e){report.cleanupError=e.code;process.exitCode=1;}
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error}));app.exit(process.exitCode||0);
}})();

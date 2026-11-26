const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict'),Module=require('node:module');
const {BrowserManager}=require('../../dist/core/browser_manager'),{TASK_OBSERVATION}=require('../../dist/core/browser_task_runtime');
const {agentClipboardUrlAllowed,agentPageSourceAllowed}=require('../../dist/security/agent_context_privacy');
const original=path.resolve('dist/security/agent_private_input.js');
let AgentPrivateInputs;
if(process.env.OYVYO_RETENTION_PREVIOUS_COMPILED){
 const isolated=new Module(original,module);isolated.filename=original;isolated.paths=Module._nodeModulePaths(path.dirname(original));
 isolated._compile(fs.readFileSync(process.env.OYVYO_RETENTION_PREVIOUS_COMPILED,'utf8'),original);AgentPrivateInputs=isolated.exports.AgentPrivateInputs;
}else ({AgentPrivateInputs}=require(original));
assert(process.env.OYVYO_RETENTION_DIR);const out=path.resolve(process.env.OYVYO_RETENTION_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const files=[__filename,process.env.OYVYO_RETENTION_PREVIOUS_COMPILED||original,'src/core/browser_manager.ts','dist/core/browser_manager.js','src/core/browser_task_runtime.ts','dist/core/browser_task_runtime.js','src/security/agent_context_privacy.ts','dist/security/agent_context_privacy.js'];
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report={schemaVersion:1,passed:false,actualChromiumObservation:true,syntheticPrivateValue:true,syntheticModelSink:true,actualProviderOrOsClipboard:false,rust:false,acceptance:'not-attested',isolatedPriorClassOverride:!!process.env.OYVYO_RETENTION_PREVIOUS_COMPILED,cases:[],frozenSha256:Object.fromEntries(files.map(p=>[path.relative(process.cwd(),p),sha(p)]))};
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-observed-retention-'));app.setPath('userData',temp);app.on('window-all-closed',()=>{});let win,manager,server;
(async()=>{try{
 await app.whenReady();server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><h1>Public form</h1>');});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 for(const name of ['email','apiToken','cpf','search']){
  const secret='Observed_fixture_value_9381_'+name,privateCase=name!=='search';
  win=new BrowserWindow({show:true,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});manager=new BrowserManager({maxConnectAttempts:1});await win.loadURL(base);assert(await manager.attachToWebContents(win.webContents,'retention-'+name));
  const scope={profileId:'fixture-profile',tabId:'fixture-'+name,url:base};let inputs=new AgentPrivateInputs(scope);inputs.watchDestruction(win.webContents,()=>inputs.clear());
  // Fixture preparation is main-world JS; production acquisition stays isolated.
  await win.webContents.executeJavaScript(`document.body.insertAdjacentHTML('beforeend', ${JSON.stringify('<input type="text" name="'+name+'" value="'+secret+'">')})`);
  const first=await manager.evaluateAgent(TASK_OBSERVATION);assert(first.fields.some(f=>f.name===name&&f.value===secret&&f.type==='text'));const safeFirst=inputs.sanitizeObservation(first);
  await win.webContents.executeJavaScript(`document.querySelector('input').remove();document.body.append(document.createTextNode(${JSON.stringify('Echo '+secret)}))`);
  const echo=await manager.evaluateAgent(TASK_OBSERVATION);assert(echo.fields.length===0&&echo.text.includes(secret));const safeEcho=inputs.sanitizeObservation(echo);inputs.clear();
  inputs=new AgentPrivateInputs(scope);inputs.watchDestruction(win.webContents,()=>inputs.clear());const safeNext=inputs.sanitizeObservation(echo);
  await win.webContents.executeJavaScript(`history.replaceState(null,'',${JSON.stringify('/?q='+encodeURIComponent(secret))})`);const urlEcho=inputs.sanitizeObservation(await manager.evaluateAgent(TASK_OBSERVATION));
  const leaks=[safeFirst,safeEcho,safeNext,urlEcho].map(v=>JSON.stringify(v).includes(secret));const urlAllowed=agentClipboardUrlAllowed(urlEcho),pageAllowed=agentPageSourceAllowed(safeNext);const noAuthority=!inputs.hasValues;
  const passed=noAuthority&&(privateCase?leaks.every(v=>!v)&&!urlAllowed&&!pageAllowed&&safeNext.privacy.imageBlocked:leaks.every(Boolean)&&urlAllowed&&pageAllowed);
  report.cases.push({name,passed,firstModelPayloadPrivate:leaks[0],laterEchoPrivate:leaks[1],nextTaskEchoPrivate:leaks[2],encodedUrlPrivate:leaks[3],urlCopyAllowed:urlAllowed,pageExportAllowed:pageAllowed,noExecutionReferences:noAuthority,imageBlocked:safeNext.privacy.imageBlocked});
  inputs.clear();await manager.disconnect();manager=undefined;win.destroy();win=undefined;
 }
 report.passed=report.cases.every(c=>c.passed);if(!report.passed)process.exitCode=1;
}catch(e){report.error=String(e.stack||e);process.exitCode=1;}finally{
 await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();if(server)await new Promise(r=>server.close(r));report.closedNativeSurfaces=!win||win.isDestroyed();
 try{fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:50});report.temporaryDataRemoved=!fs.existsSync(temp);}catch(e){report.cleanupError=e.code;process.exitCode=1;}
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error}));app.exit(process.exitCode||0);
}})();

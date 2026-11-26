// Real Chromium/AgentWorld/read leases. Timing and page are local fixtures;
// no Rust, model, full chat, manual OS user or installed-runtime acceptance.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const out=path.resolve(process.env.OYVYO_PLANNING_READ_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,...['planning_observation','agent_world','browser_manager','browser_task_runtime'].flatMap(p=>['src/core/'+p+'.ts','dist/core/'+p+'.js'])];
const frozen=Object.fromEntries(files.map(p=>[path.relative(process.cwd(),p),sha(p)]));
const report={passed:false,acceptance:'not-attested',actualChromiumAndCompiledReadLease:true,readAndPageTimingFixtures:true,actualMainChatOrRustOrModel:false,manualUser:false,frozenSha256:frozen,cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-planning-reads-'));report.temporaryRoot=root;app.setPath('userData',root);app.on('window-all-closed',()=>{});
report.fixtureHiddenRendererFlags=['disable-backgrounding-occluded-windows','disable-renderer-backgrounding','disable-background-timer-throttling'].map(flag=>{assert(app.commandLine.hasSwitch(flag));return '--'+flag;});
const {BrowserManager}=require('../../dist/core/browser_manager'),{TASK_OBSERVATION}=require('../../dist/core/browser_task_runtime');
const {rememberPlanningObservation,watchPlanningObservation}=require('../../dist/core/planning_observation');
const pause=ms=>new Promise(r=>setTimeout(r,ms));let owner,manager,server;
async function until(check,ms=2000){const end=performance.now()+ms;while(!await check()){assert(performance.now()<end,'Bounded native read fixture did not settle');await pause(5);}}
(async()=>{try{
 await app.whenReady();server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<title>Public read lease</title><p id="state">Public initial state</p><input type="password" value="SYNTHETIC_READ_SECRET_73826">');});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 owner=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});await owner.loadURL('http://127.0.0.1:'+server.address().port);
 manager=new BrowserManager({maxConnectAttempts:1});assert(await manager.attachToWebContents(owner.webContents,'planning-read-fixture'));
 const started=performance.now();const limited=await manager.evaluateAgent('(() => { while(true){} })()',{isCurrent:()=>true,timeoutMs:50});const elapsed=performance.now()-started;
 assert.equal(limited,undefined);assert(elapsed<2000);report.cases.push({name:'chromium-execution-timeout',passed:true,elapsedMs:elapsed,requestedTimeoutMs:50});
 const page={},raw=await manager.evaluateAgent(TASK_OBSERVATION);assert(raw?.text.includes('Public initial state'));rememberPlanningObservation(page,raw);
 const watch=watchPlanningObservation({owner:manager,page,read:lease=>manager.evaluateAgent(TASK_OBSERVATION,lease),isCurrent:()=>true});assert.equal(await watch.check(),'current');
 await owner.webContents.executeJavaScript("document.body.setAttribute('data-irrelevant','metadata-only');true");assert.equal(await watch.check(true),'current');
 report.cases.push({name:'metadata-only-dom-mutation-keeps-material-state',passed:true});
 await owner.webContents.executeJavaScript("document.getElementById('state').textContent='Public new receipt';true");assert.equal(await watch.check(true),'changed');watch.close();
 report.cases.push({name:'unknown-text-change-is-detected',passed:true});
 const nextPage={},nextRaw=await manager.evaluateAgent(TASK_OBSERVATION);rememberPlanningObservation(nextPage,nextRaw);
 let backendSettled=false,leaseCurrentAfterDeadline;const delayed=watchPlanningObservation({owner:manager,page:nextPage,timeoutMs:30,isCurrent:()=>true,read:lease=>{
  const read=manager.evaluateAgent('new Promise(resolve=>setTimeout(()=>resolve('+TASK_OBSERVATION+'),200))',lease);
  return read.finally(()=>{backendSettled=true;leaseCurrentAfterDeadline=lease.isCurrent();});
 }});
 assert.equal(await delayed.check(),'unavailable');const wasSettledAtDeadline=backendSettled;
 let newReads=0;const next=watchPlanningObservation({owner:manager,page:nextPage,isCurrent:()=>true,read:lease=>{newReads++;return manager.evaluateAgent(TASK_OBSERVATION,lease);}});
 if(!wasSettledAtDeadline){assert.equal(await next.check(),'unavailable');assert.equal(newReads,0);}
 await until(()=>backendSettled);assert.equal(leaseCurrentAfterDeadline,false);await until(async()=>await next.check()==='current');delayed.close();next.close();
 report.cases.push({name:'late-real-protocol-read-keeps-owner-until-settlement',passed:true,backendSettledAtHostDeadline:wasSettledAtDeadline,lateLeaseCurrent:leaseCurrentAfterDeadline});
 let current=true;const late=manager.evaluateAgent("new Promise(resolve=>setTimeout(()=>resolve('Late private value'),100))",{isCurrent:()=>current,timeoutMs:1000});await pause(20);current=false;assert.equal(await late,undefined);
 assert.equal(await manager.evaluateAgent('1+1'),2);report.cases.push({name:'retired-native-read-drops-late-value-and-reuses-context',passed:true});
 report.passed=true;
}catch(error){report.error=String(error.stack||error);}finally{
 await manager?.disconnect().catch(()=>{});if(owner&&!owner.isDestroyed())owner.destroy();server?.closeAllConnections();if(server?.listening)await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});
 report.temporaryDataRemoved=!fs.existsSync(root);report.frozenInputsUnchanged=Object.entries(frozen).every(([p,h])=>sha(p)===h);
 assert(!JSON.stringify(report).includes('SYNTHETIC_READ_SECRET_73826'));fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases,error:report.error}));app.exit(report.passed?0:1);
}})();

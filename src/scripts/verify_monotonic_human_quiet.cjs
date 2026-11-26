// Real Electron keyboard collector + exact compiled private quiet wait exported
// only in this probe. Local Date.now override is a clock fixture, not an OS clock
// change. No Rust/model/chat/task-completion or manual-user acceptance claim.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto'),Module=require('node:module');
const out=path.resolve(process.env.OYVYO_MONOTONIC_QUIET_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const frozen=Object.fromEntries([__filename,'src/main/tabs.ts','dist/main/tabs.js','src/core/browser_task_runtime.ts','dist/core/browser_task_runtime.js','src/core/agent_pointer_input.ts','dist/core/agent_pointer_input.js'].map(p=>[path.relative(process.cwd(),p),sha(p)]));
if(fs.existsSync('src/core/human_quiet.ts'))frozen['src/core/human_quiet.ts']=sha('src/core/human_quiet.ts');
if(fs.existsSync('dist/core/human_quiet.js'))frozen['dist/core/human_quiet.js']=sha('dist/core/human_quiet.js');
const report={passed:false,acceptance:'not-attested',actualElectronKeyboardCollector:true,readOnlyPrivateFunctionExport:true,localClockFixture:true,actualOsClockChanged:false,actualBrowserTask:false,actualRustOrModels:false,manualUser:false,frozenSha256:frozen,cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-mono-quiet-'));report.temporaryRoot=root;report.fixtureHiddenRendererFlags=['disable-backgrounding-occluded-windows','disable-renderer-backgrounding','disable-background-timer-throttling'].map(flag=>{assert(app.commandLine.hasSwitch(flag));return '--'+flag;});app.setPath('userData',root);app.on('window-all-closed',()=>{});
const {beginAgentPointerInput}=require('../../dist/core/agent_pointer_input');
const tabs=require('../../dist/main/tabs'),{windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry');
const filename=path.resolve('dist/core/browser_task_runtime.js'),probe=new Module(filename,module);probe.filename=filename;probe.paths=Module._nodeModulePaths(path.dirname(filename));
probe._compile(fs.readFileSync(filename,'utf8')+'\nexports.__probeQuietWait = waitForHumanQuietBase;\n',filename);const waitQuiet=probe.exports.__probeQuietWait;assert.equal(typeof waitQuiet,'function');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));const realDate=Date.now;let owner,server;
async function until(test,budget=3000){const end=performance.now()+budget;while(!await test()){assert(performance.now()<end,'Native fixture event was not observed');await pause(5);}}
(async()=>{let exit=0;try{
 await app.whenReady();server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<title>Public keyboard timing</title><input autofocus aria-label="Public fixture input"><p>Public timing fixture</p>');});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const profile={id:'monotonic-quiet-profile',partition:'persist:monotonic-quiet-profile',status:'active'};
 owner=new BrowserWindow({show:false,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});const windowId=`window-${owner.id}`;await owner.loadURL('data:text/html,<title>Public fixture shell</title>');registry.bindWindow(owner,profile);assert(registry.activateWindow(owner,profile));
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===windowId?owner:null,getBrowserSession:p=>session.fromPartition(p),isBusy:()=>false});assert(tabs.setCanvasBounds({x:0,y:124,width:800,height:444},windowId));
 for(const mode of ['normal','backward','forward']){
  const tabId='quiet-'+mode;tabs.createTab('http://127.0.0.1:'+server.address().port,profile,{id:tabId,targetWindowId:windowId,activation:'foreground'});tabs.switchToTab(tabId);const contents=tabs.getBrowserTabs().get(tabId).view.webContents;
  if(contents.isLoading())await new Promise(resolve=>contents.once('did-stop-loading',resolve));contents.focus();
  const snapshot=()=>tabs.getTabInteractionSnapshot(tabId);contents.sendInputEvent({type:'keyDown',keyCode:'H'});await until(()=>snapshot().isInteracting===true);
  const down=snapshot();let stop=false,resolved=false,resolvedAt,settledSnapshot,error;
  const started=performance.now();const waiting=waitQuiet({getHumanInteraction:snapshot},down,()=>{if(stop)throw new Error('Probe cancelled after bounded observation');}).then(value=>{resolved=true;resolvedAt=performance.now();settledSnapshot=value;},e=>{error=e.message;});
  await pause(200);assert(!resolved,'Held input cannot become quiet');
  if(mode==='backward')Date.now=()=>realDate()+60000;
  contents.sendInputEvent({type:'keyUp',keyCode:'H'});await until(()=>snapshot().isInteracting!==true);const releasedAt=performance.now(),released=snapshot();
  Date.now=mode==='forward'?()=>realDate()+60000:realDate;
  await Promise.race([waiting,pause(2500)]);
  const pendingAtBound=!resolved&&!error;if(pendingAtBound){stop=true;await waiting;}
  Date.now=realDate;
  const elapsed=resolvedAt===undefined?null:resolvedAt-releasedAt;
  const quietEnough=settledSnapshot?.idleForMs===undefined?elapsed>=750:settledSnapshot.idleForMs>=800&&elapsed>=750;
  report.cases.push({mode,passed:resolved&&!error&&quietEnough,pendingAtBound,downHeld:down.isInteracting===true,releaseUnheld:released.isInteracting!==true,wallTimeFutureAfterRelease:released.lastAt>realDate()+50000,elapsedAfterObservedReleaseMs:elapsed,heldObservedMs:releasedAt-started,settledIdleForMs:settledSnapshot?.idleForMs??null,explicitProbeCancellationAfterBound:pendingAtBound,...(error?{error}:{})});
 }
 const tabId=tabs.getActiveTabId(),contents=tabs.getBrowserTabs().get(tabId).view.webContents;
 for(const mode of ['pointer-backward','pointer-forward']){
  const before=tabs.getTabInteractionSnapshot(tabId),done=beginAgentPointerInput(contents,'Input.dispatchMouseEvent',{type:'mousePressed',x:20,y:20,button:'left'});let seen;
  const observe=(_event,input)=>{if(input.type==='mouseDown')seen={type:input.type,x:input.x,y:input.y,button:input.button};};contents.on('before-mouse-event',observe);
  const started=performance.now();
  try{
   Date.now=mode==='pointer-backward'?()=>realDate()-60000:()=>realDate()+60000;
   await pause(mode==='pointer-backward'?1100:100);
   contents.sendInputEvent({type:'mouseDown',x:20,y:20,button:'left',clickCount:1});await until(()=>Boolean(seen));
   const after=tabs.getTabInteractionSnapshot(tabId),delta=after.sequence-before.sequence;
   assert.deepEqual(seen,{type:'mouseDown',x:20,y:20,button:'left'},'Native event must match the staged marker exactly');
   report.cases.push({mode,passed:mode==='pointer-backward'?delta===1:delta===0,activitySequenceDelta:delta,elapsedSinceMarkerMs:performance.now()-started,markerStagedWithoutCdpDispatch:true,nativeMouseEvent:seen});
  }finally{
   Date.now=realDate;done();contents.removeListener('before-mouse-event',observe);contents.sendInputEvent({type:'mouseUp',x:20,y:20,button:'left',clickCount:1});await pause(25);
  }
 }
 report.passed=report.cases.every(c=>c.passed);
}catch(error){report.error=String(error.stack||error);report.passed=false;}finally{
 Date.now=realDate;if(owner&&!owner.isDestroyed())owner.destroy();if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 fs.rmSync(root,{recursive:true,force:true});report.temporaryDataRemoved=!fs.existsSync(root);report.frozenInputsUnchanged=Object.entries(frozen).every(([p,h])=>sha(p)===h);
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases,error:report.error}));app.exit(report.passed?0:1);
}})();

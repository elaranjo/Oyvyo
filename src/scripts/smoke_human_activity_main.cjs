/* Actual checkout bootstrap/chat/React/preload/Rust/SQLite. Native input
 * events are test-injected via Electron sendInputEvent, not a manual OS user.
 * Planner/assessors and native focus/occlusion are explicit fixtures. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process'),CDP=require('chrome-remote-interface'),electron=require('electron');
const out=process.env.OYVYO_HUMAN_ACTIVITY_REPORT_DIR,requestedMode=process.env.OYVYO_HUMAN_ACTIVITY_MODE||'planning',chromeInput=requestedMode.startsWith('chrome-'),mode=chromeInput?requestedMode.slice(7):requestedMode;assert.ok(out);assert.ok(['planning','planning-unknown','prolonged-planning','planning-admission','planning-dom-unknown','pointer-planning','native-keyboard','native-pointer','native-held-pointer','native-scroll','execution','permission-denied','assessment-effect','assessment-completion','assessment-effect-unknown','assessment-completion-unknown','tab-switch-planning','background-tab-task','background-window-task','cua-intervention','cua-held-key','cua-held-mouse'].includes(mode));fs.mkdirSync(out,{recursive:true});
if(chromeInput)assert.ok(['planning','execution','assessment-effect','assessment-completion'].includes(mode));
const prolongedMode=mode==='prolonged-planning',prolongedWaitMs=Number(process.env.OYVYO_HUMAN_ACTIVITY_DELAY_MS||90000),prolongedAfterResumeMs=Number(process.env.OYVYO_HUMAN_ACTIVITY_AFTER_RESUME_MS||0);
if(prolongedMode){assert.ok([90000,140000].includes(prolongedWaitMs));assert.ok([0,12000].includes(prolongedAfterResumeMs));}
const domUnknownMode=mode==='planning-dom-unknown';
const assessmentMode=mode.startsWith('assessment-'),unknownActivity=mode.endsWith('-unknown');
const tabSwitchMode=mode==='tab-switch-planning',backgroundWindowMode=mode==='background-window-task',backgroundTaskMode=mode==='background-tab-task'||backgroundWindowMode,cuaMode=mode.startsWith('cua-'),heldCuaMode=['cua-held-key','cua-held-mouse'].includes(mode);
const permissionDeniedMode=mode==='permission-denied';
const taskMode=domUnknownMode||mode==='planning-admission'||prolongedMode||cuaMode||tabSwitchMode||backgroundTaskMode||assessmentMode||['planning','planning-unknown','pointer-planning','execution','permission-denied'].includes(mode);
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-human-activity-')),sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'),binary=path.resolve('target/release/oyvyo-agent');
const files=['src/main/ipc.ts','dist/main/ipc.js','src/core/agent_observation_window.ts','dist/core/agent_observation_window.js','src/ui/interaction_wait.ts','src/ui/App.tsx','src/ui/ChatPanel.tsx','src/ui/i18n.tsx','src/agents/task_contracts.ts','src/global.d.ts','src/i18n/en.json','src/i18n/pt-BR.json','src/main/tabs.ts','dist/main/tabs.js','src/main/tab_cdp_coordinator.ts','dist/main/tab_cdp_coordinator.js','src/main/chat.ts','src/core/browser_task_runtime.ts','src/core/rust_sidecar_client.ts','src/core/debugger_adapter.ts','src/core/agent_pointer_input.ts','src/core/agent_input_fence.ts','src/core/agent_assessment_scope.ts','src/ai/human_interaction.ts','src/core/agent_world.ts','dist/core/agent_world.js','dist/ai/human_interaction.js','dist/core/debugger_adapter.js','dist/electron-main.js','dist/main.js','dist/main/chat.js','dist/core/browser_task_runtime.js','dist/core/rust_sidecar_client.js','dist/preload.js','dist/ui/bundle.js','target/release/oyvyo-agent',__filename];
if(fs.existsSync('dist/core/agent_assessment_scope.js'))files.push('dist/core/agent_assessment_scope.js');
if(fs.existsSync('dist/core/agent_input_fence.js'))files.push('dist/core/agent_input_fence.js');
if(fs.existsSync('dist/core/agent_pointer_input.js'))files.push('dist/core/agent_pointer_input.js');
for(const file of ['src/core/planning_observation.ts','dist/core/planning_observation.js'])if(fs.existsSync(file))files.push(file);
files.push('src/main/window_input_activity.ts','dist/main/window_input_activity.js','src/core/human_quiet.ts','dist/core/human_quiet.js');
const report={schemaVersion:1,mode:requestedMode,scenario:mode,chromeInput,domUnknownMode,prolongedMode,prolongedWaitMs,prolongedAfterResumeMs,plannerStreams:[],temporaryRoot:root,frozenSha256:Object.fromEntries(files.map(f=>[path.isAbsolute(f)?path.relative(process.cwd(),f):f,sha(f)])),nativeComputerUseInput:cuaMode,fixtureNativeKeyboard:!cuaMode&&!tabSwitchMode&&!unknownActivity&&!['native-pointer','pointer-planning'].includes(mode),fixtureUnknownNavigation:unknownActivity&&!domUnknownMode,fixtureUnknownDom:domUnknownMode,fixtureNativePointer:['native-pointer','pointer-planning'].includes(mode),manualOsUser:false,fixturePlannerAndAssessors:true,fixtureConsent:true,debuggerTimingControlled:['execution','planning-admission'].includes(mode),fixtureNativeFocusAndOcclusionFlags:true,probeUncaughtExceptionExitCode:87,actualMainTask:taskMode,knownAgentActionScopesAreFixture:!taskMode,modelInference:false,packagedApp:false,acceptance:'not-attested',passed:false};fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
let child,shell,inspector,server,sidecarPid,profile,port,heldResponse,heldClosed=false,plannerRequests=0,physicalEffects=0,submissions=0,heldAssessment=false,heldAssessmentPhase;const logs=[],prompts=[],presses=[],effectControls=[],plannerTimes=[];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function assertSameActivity(after,before){
 const {idleForMs:afterIdle,...afterIdentity}=after,{idleForMs:beforeIdle,...beforeIdentity}=before;
 assert.deepEqual(afterIdentity,beforeIdentity);
 if(beforeIdle!==undefined)assert.ok(Number.isFinite(afterIdle)&&afterIdle>=beforeIdle,'Elapsed idle duration may advance; activity identity must stay unchanged');
}
async function waitFor(check,timeout=15000){const end=Date.now()+timeout;let last;while(Date.now()<end){try{const v=await check();if(v)return v;}catch(e){last=e;}if(child&&(child.exitCode!==null||child.signalCode!==null))throw new Error('Main exited before expected observation');await delay(50);}throw new Error('Observation timed out: '+(last?.message||'not ready'));}
async function evaluate(client,expression){new Function(expression);const r=await client.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
const ui=e=>evaluate(shell,e),native=e=>evaluate(inspector,e);
function rows(){return execFileSync('ps',['-axo','pid=,ppid=,command='],{encoding:'utf8'}).split('\n').flatMap(l=>{const m=l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);return m?[{pid:+m[1],parent:+m[2],command:m[3]}]:[];});}
const checkpointArgs=()=>['-c',"import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select task_id,revision,payload,checksum from checkpoints order by revision desc limit 1').fetchone()\nassert r and hashlib.sha256(r[2].encode()).hexdigest()==r[3]\nprint(json.dumps({'taskId':r[0],'revision':r[1],'payload':json.loads(r[2]),'checksum':r[3]}))",path.join(root,'user-data','profiles',profile.id,'agent-operational.sqlite3')];
function checkpoint(){return JSON.parse(execFileSync('python3',checkpointArgs(),{encoding:'utf8',stdio:['ignore','pipe','pipe']}));}

(async()=>{try{
 server=http.createServer((req,res)=>{
  if(req.url==='/fixture'){res.setHeader('content-type','text/html');res.end(`<!doctype html><title>Human activity fixture</title><style>body{padding:120px}button{padding:24px}</style>${permissionDeniedMode?'<form id="sensitive" action="/submit" method="post"><label>Email <input type="email" name="email" autocomplete="email" value="synthetic@example.invalid"></label><button id="submit" type="submit">Send request</button></form>':'<button id="open">Open panel</button>'}${mode==='execution'?'<button id="confirm">Confirm receipt</button>':''}<output id="receipt">Awaiting action</output><script>for(const b of document.querySelectorAll('button')){b.addEventListener('pointerdown',e=>fetch('/press',{method:'POST',body:JSON.stringify({trusted:e.isTrusted,control:b.id})}));b.onclick=async e=>{if(b.type==='submit')return;const r=await fetch('/effect',{method:'POST',body:JSON.stringify({trusted:e.isTrusted,control:b.id})});document.getElementById('receipt').innerHTML='<section id="panel">'+await r.text()+'</section>'}}document.getElementById('sensitive')?.addEventListener('submit',async e=>{e.preventDefault();await fetch('/submit',{method:'POST',body:new FormData(e.target)});document.getElementById('receipt').textContent='SUBMISSION_SENT'})</script>`);return;}
  if(req.url==='/submit'){submissions++;res.end('submitted');return;}
  if(req.url==='/effect'||req.url==='/press'){let body='';req.on('data',c=>body+=c);req.on('end',()=>{const data=JSON.parse(body);assert.equal(data.trusted,true);if(req.url==='/press'){presses.push(data.control);res.end('recorded');}else{physicalEffects++;effectControls.push(data.control);res.end('PUBLIC_ACTIVITY_RECEIPT');}});return;}
  res.setHeader('content-type','application/json');
  if(req.url==='/api/tags'){res.end(JSON.stringify({models:[{name:'fixture-human-activity'}]}));return;}
  let body='';req.on('data',c=>body+=c);req.on('end',()=>{try{
   if(req.url==='/api/show'){res.end(JSON.stringify({capabilities:['completion'],details:{families:['llama']},model_info:{}}));return;}
   assert.equal(req.url,'/api/chat');const request=JSON.parse(body),messages=request.messages||[],prompt=messages.at(-1)?.content||'',system=messages.find(message=>message.role==='system')?.content||'',fullPrompt=messages.map(message=>typeof message.content==='string'?message.content:'').join('\n');prompts.push(prompt);
   if(request.format?.properties?.verdict){report.sensitiveActionRelevanceReviews=(report.sensitiveActionRelevanceReviews||0)+1;res.end(JSON.stringify({message:{content:JSON.stringify({verdict:'aligned',explanation:'The user explicitly requested this form submission.'})},done:true}));return;}
   if(request.format?.properties?.kind){res.end(JSON.stringify({message:{content:JSON.stringify({kind:'browser_task'})},done:true}));return;}
   if(request.format?.properties?.deliveries&&request.format?.properties?.clarification){const assessment={schema_version:1,objective:prompt.split('\n\nReturn exactly one JSON object')[0],deliveries:['browser_action'],required_context:['current_page'],clarification:null,...(request.format.properties.reading_scope?{reading_scope:'none',first_search:null}:{})};res.end(JSON.stringify({message:{content:JSON.stringify(assessment)},done:true}));return;}
   if(fullPrompt.includes('CURRENT CONTROLS (prioritized by overlap with the task):')||fullPrompt.includes('CURRENT CONTROLS (in observation order;')){
    plannerRequests++;plannerTimes.push(Date.now());const stream={sequence:plannerRequests,requestedAt:Date.now(),closedAt:null};report.plannerStreams.push(stream);res.on('close',()=>{stream.closedAt=Date.now();});if(mode==='planning-admission'&&plannerRequests===1)report.firstPlannerCheckpoint=checkpoint();if(cuaMode||prolongedMode){assert.ok(plannerRequests<=5);heldResponse=res;res.on('close',()=>heldClosed=true);return;}if(!assessmentMode&&mode!=='execution'&&mode!=='planning-admission'&&mode!=='permission-denied'&&plannerRequests===1){heldResponse=res;res.on('close',()=>heldClosed=true);return;}
    if(plannerRequests>2){assert.ok(fullPrompt.includes('PUBLIC_ACTIVITY_RECEIPT'),'A follow-up finish proposal requires the current receipt');res.end(JSON.stringify({message:{content:JSON.stringify({action_type:'finish',target_id:null,x:null,y:null,value:'PUBLIC_ACTIVITY_RECEIPT',thought:'The current page shows the requested receipt',effect_dependency:'independent'})},done:true}));return;}
    const controlsBlock=fullPrompt.match(/CURRENT CONTROLS \([^\n]*\):\n(".*?")\nRECENT ACTION HISTORY/s)?.[1],controls=controlsBlock?JSON.parse(controlsBlock):'',name=permissionDeniedMode?'Send request':mode==='execution'&&plannerRequests===2?'Confirm receipt':'Open panel',target=controls.match(new RegExp('\\[(\\d+)\\] button "'+name+'"'));
    assert.ok(target);res.end(JSON.stringify({message:{content:JSON.stringify({action_type:'click',target_id:+target[1],x:null,y:null,value:null,thought:'The public panel and receipt become visible',effect_dependency:'independent'})},done:true}));return;
   }
   if(fullPrompt.includes('BEFORE PAGE (reference before_page)')){if(mode.startsWith('assessment-effect')&&!heldAssessment){heldAssessment=true;heldAssessmentPhase='effect';heldResponse=res;res.on('close',()=>heldClosed=true);return;}const page=JSON.parse(fullPrompt.match(/AFTER PAGE \(reference after_page\): (.*)/)?.[1]||'{}');res.end(JSON.stringify({message:{content:JSON.stringify({effect:page.text?.includes('PUBLIC_ACTIVITY_RECEIPT')?'confirmed':'not_confirmed',impact:'nonblocking',evidence:['before_page','after_page'],uncertainty:null})},done:true}));return;}assert.ok(fullPrompt.includes('TASK COMPLETION ASSESSMENT'));const page=JSON.parse(fullPrompt.match(/CURRENT PAGE \(reference page_after\): (.*)/)?.[1]||'{}'),complete=page.text?.includes('PUBLIC_ACTIVITY_RECEIPT')===true;
   if(mode.startsWith('assessment-completion')&&complete&&!heldAssessment){heldAssessment=true;heldAssessmentPhase='completion';heldResponse=res;res.on('close',()=>heldClosed=true);return;}
   res.end(JSON.stringify({message:{content:JSON.stringify({answer:(complete)?{schema_version:1,text:('Fixture independently checks current receipt')}:null,status:complete?'complete':'pending',completed:complete,quote:complete?'PUBLIC_ACTIVITY_RECEIPT':null,confidence:.99,evidence:['page_after'],explanation:'Fixture independently checks current receipt',next_requirement:complete?null:{kind:'action',missing_delivery:'Public receipt absent',next_step:mode==='execution'&&plannerRequests>0?'Confirm receipt':'Open panel'}})},done:true}));
  }catch(error){report.providerFixtureErrors??=[];report.providerFixtureErrors.push({url:req.url,error:error.message});res.statusCode=500;res.end(JSON.stringify({error:error.message}));}});
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));const endpoint=`http://127.0.0.1:${server.address().port}`,url=endpoint.replace('127.0.0.1','localhost')+'/fixture';
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));port=listener.address().port;await new Promise(r=>listener.close(r));
 const env={...process.env,OYVYO_AGENT_BIN:binary,OYVYO_LLAMA_SERVER:path.resolve('build-resources/llama-runtime/llama-server'),OYVYO_BROWSER_SMOKE_DIAGNOSTICS:'1',NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost',HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1',ALL_PROXY:'http://127.0.0.1:1'};delete env.ELECTRON_RUN_AS_NODE;delete env.NODE_OPTIONS;
 child=spawn(electron,['--inspect=127.0.0.1:0',path.resolve('dist/electron-main.js'),`--user-data-dir=${path.join(root,'user-data')}`,`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--disable-background-networking','--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check'],{cwd:root,env,stdio:['ignore','pipe','pipe']});child.stdout.on('data',c=>logs.push(String(c)));child.stderr.on('data',c=>logs.push(String(c)));
 const target=await waitFor(async()=>(await CDP.List({port})).find(t=>t.type==='page'&&/index\.html/.test(t.url)));shell=await CDP({port,target});
 await waitFor(()=>ui("(()=>{const r=document.querySelector('.tabs-list')?.getBoundingClientRect();return typeof window.electronBrowser?.createTab==='function'&&r?.width>0&&r?.height>0&&document.querySelectorAll('.tab-item').length>0})()"));
 await waitFor(async()=>(await ui('window.electronBrowser.getRustSidecarStatus()')).state==='ready');profile=(await ui('window.electronBrowser.getCurrentProfile()')).profile;sidecarPid=rows().find(r=>r.parent===child.pid&&r.command.includes(binary))?.pid;assert.ok(sidecarPid);
 const ws=await waitFor(()=>logs.join('').match(/Debugger listening on (ws:\/\/[^\s]+)/)?.[1]);inspector=await CDP({target:ws});
 const tabsModule=JSON.stringify(path.resolve('dist/main/tabs.js'));await native(`(()=>{const e=process.mainModule.require('electron');e.app.focus({steal:true});for(const w of e.BrowserWindow.getAllWindows()){w.show();w.focus();}global.activityTabs=process.mainModule.require(${tabsModule});process.once('uncaughtException',error=>{console.error('ACTIVITY_PROBE_UNCAUGHT',String(error.stack||error));e.app.exit(87);});return true})()`);
 const settings=await ui('window.electronBrowser.getSettings()');assert.equal((await ui(`window.electronBrowser.updateSettings(${JSON.stringify({...settings.settings,provider:'ollama',ollamaUrl:endpoint,models:{controller:'fixture-human-activity',perception:'fixture-human-activity',action:'fixture-human-activity',planning:'fixture-human-activity'},useEmbeddedModels:false,simulateHuman:false,aiControlEnabled:false,allowRemoteScreenshotAnalysis:false})})`)).success,true);
 assert.equal((await ui(`window.electronBrowser.navigate(${JSON.stringify(url)})`)).success,true);await waitFor(async()=>{const list=await ui('window.electronBrowser.getTabList()');return list.tabs.some(t=>t.id===list.activeTabId&&t.url===url&&!t.isLoading);});
 await ui("(()=>{const b=document.querySelector('.agent-toggle-btn');if(!b.classList.contains('active'))b.click();return true})()");await ui('window.electronBrowser.focusActiveTab()');
 // Start only after the chat side-panel resize settles; otherwise the first
 // document capture can race the browser viewport animation in this harness.
 await delay(800);
 await ui(`(()=>{window.activityWaitEvents=[];window.electronBrowser.onAgentStatus(e=>{if(e.progress?.type==='interactionWait')window.activityWaitEvents.push(e);});return true})()`);
  await ui(`(()=>{window.activityApprovals=[];window.activityPendingPermission=null;window.electronBrowser.onPermissionRequest(r=>{const approved=${permissionDeniedMode?'false':`r.currentUrl===${JSON.stringify(url)}&&['click','clickId'].includes(r.command.type)&&(!r.destinationOrigin||r.destinationOrigin===${JSON.stringify(new URL(url).origin)})`};window.activityApprovals.push({id:r.id,approved,risk:r.risk,actionId:r.actionId,pageGeneration:r.pageGeneration});if(${permissionDeniedMode}){window.activityPendingPermission={id:r.id,risk:r.risk,actionId:r.actionId,pageGeneration:r.pageGeneration};return;}window.electronBrowser.resolvePermission(r.id,approved,'Isolated local public fixture only');});return true})()`);
 if(process.env.OYVYO_OBSERVATION_DIAGNOSTICS==='1'){
  await inspector.Debugger.enable();const file='dist/core/agent_observation_window.js',lines=fs.readFileSync(file,'utf8').split('\n');const line=lines.findIndex(s=>s.includes('before.documentId !== after.documentId'));assert.ok(line>=0);
  await inspector.Debugger.setBreakpointByUrl({urlRegex:'dist/core/agent_observation_window\\.js$',lineNumber:line,condition:`(()=>{global.observationDiagnostics??=[];if(observationDiagnostics.length<64)observationDiagnostics.push({before,after,signatureBefore:options.signature(before),signatureAfter:options.signature(after),targetCount:targets.length});return false})()`});
 }
 if(process.env.OYVYO_SANITIZATION_DIAGNOSTICS==='1'){
  await inspector.Debugger.enable();const file='dist/core/browser_task_runtime.js',lines=fs.readFileSync(file,'utf8').split('\n'),line=lines.findIndex(s=>s.includes('if (!privateInputs.isSanitized(observation))'));assert.ok(line>=0);
  const condition=`(()=>{global.sanitizationDiagnostics??=[];const visit=(value,path)=>{if(privateInputs.isSanitized(value))return;if(value&&typeof value==='object'){if(Array.isArray(value)){value.forEach((child,index)=>visit(child,path+'/'+index));return;}for(const [key,child] of Object.entries(value)){if(!privateInputs.isSanitized(key))sanitizationDiagnostics.push({path,key,kind:'private-key'});visit(child,path+'/'+key)}return;}const safe=typeof value==='string'?privateInputs.sanitizeText(value):'';sanitizationDiagnostics.push({path,kind:typeof value,length:typeof value==='string'?value.length:undefined,emailLike:typeof value==='string'&&value.includes('@'),hasRedaction:typeof value==='string'&&value.includes('[redacted]'),sanitizedLength:safe.length,sanitizedIsMarker:safe==='[redacted]'})};visit(observation,'$');return false})()`;
  new Function(condition);await inspector.Debugger.setBreakpointByUrl({urlRegex:'dist/core/browser_task_runtime\\.js$',lineNumber:line,condition});
 }
 if(process.env.OYVYO_HELD_SCOPE_DIAGNOSTICS==='1'){
  await inspector.Debugger.enable();const file='dist/core/browser_task_runtime.js',lines=fs.readFileSync(file,'utf8').split('\n');const line=lines.findIndex(s=>s.includes('Page, objective, tab, or human activity changed during completion reasoning.'));assert.ok(line>=0);
  await inspector.Debugger.setBreakpointByUrl({urlRegex:'dist/core/browser_task_runtime\\.js$',lineNumber:line,condition:`(()=>{global.heldAssessmentDiagnostics??=[];heldAssessmentDiagnostics.push({activity:options.getHumanInteraction?.(),activitySequence,objectiveRevision,objectiveRevisionAtStart,scope:options.browserScope,currentTab,currentPage:currentPage&&{url:currentPage.url,text:currentPage.text,width:currentPage.width,height:currentPage.height,signature:signature(currentPage)},page:{url:page.url,text:page.text,width:page.width,height:page.height,signature:signature(page)},readQuoteCurrent,scopeCurrent:browserScopeIsCurrent(deps.browserManager,options.browserScope)});return false})()`});
 }
 if(mode==='planning-admission'){
  await inspector.Debugger.enable();const file='dist/core/browser_task_runtime.js',lines=fs.readFileSync(file,'utf8').split('\n'),line=lines.findIndex(s=>s.includes('const planningController = new AbortController()'));assert.ok(line>=0);
  const condition=`(()=>{if(global.preparationIntervention)return false;const before=activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId());const journal=JSON.parse(process.mainModule.require('node:child_process').execFileSync('python3',${JSON.stringify(checkpointArgs())},{encoding:'utf8'}));const c=activityTabs.getActiveTab().view.webContents;c.sendInputEvent({type:'keyDown',keyCode:'H'});c.sendInputEvent({type:'keyUp',keyCode:'H'});global.preparationIntervention={before,after:activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId()),journal};return false})()`;
  new Function(condition);const breakpoint=await inspector.Debugger.setBreakpointByUrl({urlRegex:'dist/core/browser_task_runtime\\.js$',lineNumber:line,condition});assert.equal(breakpoint.locations.length,1);report.preparationBoundary={line:line+1,compiledSha256:sha(file),conditionInjectsNativeInputOnly:true};
 }
 if(mode==='execution'){
  await inspector.Debugger.enable();const file='dist/ai/human_interaction.js',lines=fs.readFileSync(file,'utf8').split('\n');const candidates=lines.flatMap((line,index)=>line.includes("type: 'mousePressed'")?[index-1]:[]);assert.equal(candidates.length,1);assert.ok(lines[candidates[0]].includes('await input.dispatchMouseEvent'));
  const condition=`(()=>{if(global.executionIntervention)return false;try{const before=activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId());const journal=JSON.parse(process.mainModule.require('node:child_process').execFileSync('python3',${JSON.stringify(checkpointArgs())},{encoding:'utf8'}));const c=${chromeInput?"activityTabs.getMainWindowRef(activityTabs.getActiveTabId()).webContents":"activityTabs.getActiveTab().view.webContents"};c.focus();c.sendInputEvent({type:'keyDown',keyCode:'H'});c.sendInputEvent({type:'keyUp',keyCode:'H'});global.executionIntervention={before,after:activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId()),journal};}catch(e){global.executionIntervention={failure:String(e.stack||e)};}return false})()`;
  new Function(condition);const breakpoint=await inspector.Debugger.setBreakpointByUrl({urlRegex:'dist/ai/human_interaction\\.js$',lineNumber:candidates[0],condition});assert.equal(breakpoint.locations.length,1);report.executionBoundary={line:candidates[0]+1,compiledSha256:sha(file),conditionInjectsNativeInputOnly:true};
 }
 let taskTabId,extraTabId;
 if(tabSwitchMode||backgroundTaskMode){const list=await ui('window.electronBrowser.getTabList()');taskTabId=list.activeTabId;const extra=await ui(`window.electronBrowser.createTab(${JSON.stringify(url)},{activation:'background'})`);assert.equal(extra.success,true);extraTabId=extra.tabId;assert.ok(extraTabId!==taskTabId);assert.equal((await ui('window.electronBrowser.getTabList()')).activeTabId,taskTabId);
  if(backgroundWindowMode){
   assert.equal((await ui(`window.electronBrowser.openTabInNewWindow(${JSON.stringify(extraTabId)})`)).success,true,'The unrelated tab should open in another native window before the task begins');
   await waitFor(()=>native(`(()=>{const tabs=process.mainModule.require(${tabsModule});const taskOwner=tabs.getMainWindowRef(${JSON.stringify(taskTabId)}),otherOwner=tabs.getMainWindowRef(${JSON.stringify(extraTabId)});return taskOwner&&otherOwner&&taskOwner.id!==otherOwner.id&&otherOwner.webContents.getURL().includes('index.html')?true:false})()`));
   report.primaryWindowId=await native(`process.mainModule.require(${tabsModule}).getMainWindowRef(${JSON.stringify(taskTabId)}).id`);
   report.backgroundWindowId=await native(`process.mainModule.require(${tabsModule}).getMainWindowRef(${JSON.stringify(extraTabId)}).id`);
   assert.notEqual(report.primaryWindowId,report.backgroundWindowId);
   await native(`process.mainModule.require(${tabsModule}).getMainWindowRef(${JSON.stringify(taskTabId)}).focus()`);
  }
 }
 const beforeActivity=await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())');
 if(taskMode){
  await ui(`(()=>{window.activityResult=null;window.electronBrowser.sendChat(${JSON.stringify(permissionDeniedMode?'Envie a solicitação usando o formulário da página.':mode==='execution'?'Abra o painel público e confirme o recibo público.':'Abra Open panel e confirme o recibo público.')}).then(v=>window.activityResult=v,e=>window.activityResult={error:String(e)});return true})()`);
  if(mode==='planning-admission'){const boundary=await waitFor(()=>native('global.preparationIntervention'));assert.equal(boundary.after.sequence,boundary.before.sequence+1);report.preparationIntervention=boundary;report.before=boundary.journal;assert.equal(report.before.payload.state.budget.action_used,0);}
  else if(mode==='execution'){
   const boundary=await waitFor(()=>native('global.executionIntervention'));assert.ok(!boundary.failure,JSON.stringify(boundary));assert.equal(boundary.after.sequence,boundary.before.sequence+1);assert.equal(boundary.after.origin,'human');report.executionIntervention=boundary;report.before=boundary.journal;assert.equal(report.before.payload.state.budget.action_used,1);
  }else if(permissionDeniedMode){
   const pending=await waitFor(()=>ui('window.activityPendingPermission'));
   assert.equal(pending.risk,'sensitive');report.pendingPermission=pending;report.before=checkpoint();
   assert.equal(report.before.payload.state.stage,'proposed');assert.equal(report.before.payload.state.pending_action_id,pending.actionId);
   assert.equal((await ui(`window.electronBrowser.resolvePermission(${JSON.stringify(pending.id)},false,'Synthetic user denied the form submission')`)).success,true);
  }else{await waitFor(()=>heldResponse);report.before=checkpoint();assert.equal(report.before.payload.state.budget.action_used,assessmentMode?1:0);if(assessmentMode){assert.equal(physicalEffects,1);assert.equal(plannerRequests,1);report.heldAssessmentPhase=heldAssessmentPhase;assert.equal(heldAssessmentPhase,mode.slice('assessment-'.length).replace('-unknown',''));}}
  if(mode==='planning-admission')assert.equal(report.before.payload.state.budget.planning_used,0);else assert.ok(report.before.payload.state.budget.planning_used>0);

 }else{
  await native('(()=>{const id=activityTabs.getActiveTabId();global.endActivityOuter=activityTabs.beginAgentTabAction(id);global.endActivityInner=activityTabs.beginAgentTabAction(id);return true})()');
  await native(`(async()=>{const c=activityTabs.getActiveTab().view.webContents;global.pointerProbeAdapter=new (process.mainModule.require(${JSON.stringify(path.resolve('dist/core/debugger_adapter.js'))}).WebContentsDebuggerAdapter)();await pointerProbeAdapter.attach(c,activityTabs.getActiveTabId());const input=pointerProbeAdapter.captureInputSession();global.pointerProbeInput=input;await input.dispatchKeyEvent({type:'keyDown',key:'k',code:'KeyK',windowsVirtualKeyCode:75});await input.dispatchKeyEvent({type:'keyUp',key:'k',code:'KeyK',windowsVirtualKeyCode:75});await input.dispatchMouseEvent({type:'mousePressed',x:10.25,y:10.75,button:'left',clickCount:1});if(${JSON.stringify(mode)}!=='native-held-pointer')await input.dispatchMouseEvent({type:'mouseReleased',x:10.25,y:10.75,button:'left',clickCount:1});return true})()`);
  assert.equal((await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())')).sequence,beforeActivity.sequence);report.agentCdpKeyboardAndGuardedMouseNotCountedHuman=true;
  if(mode==='native-scroll'){
   await native(`(async()=>{const c=activityTabs.getActiveTab().view.webContents;await c.executeJavaScript("document.documentElement.style.scrollBehavior='smooth';document.body.style.minHeight='14000px';window.scrollTo({top:0,behavior:'instant'});true");const world=new(process.mainModule.require(${JSON.stringify(path.resolve('dist/core/agent_world.js'))}).AgentWorld)();const interaction=new(process.mainModule.require(${JSON.stringify(path.resolve('dist/ai/human_interaction.js'))}).HumanInteraction)({client:pointerProbeAdapter,evaluateAgent:expression=>world.evaluate(pointerProbeAdapter,expression,()=>true)});await interaction.scrollSmooth(2000);return true})()`);
   report.scrollAtReturn=await native('activityTabs.getActiveTab().view.webContents.executeJavaScript("window.scrollY")');
  }

 }
 let afterActivity;
 if(cuaMode){
  if(heldCuaMode)await native(`(()=>{global.cuaHoldEvents=[];const c=activityTabs.getActiveTab().view.webContents;const record=(type)=>{if(cuaHoldEvents.length<256)cuaHoldEvents.push({type,at:Date.now(),activity:activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())})};if(${JSON.stringify(mode)}==='cua-held-key')c.on('before-input-event',(_e,input)=>{if(input.key?.toLowerCase()==='h'&&['keyDown','keyUp'].includes(input.type))record(input.type)});else c.on('before-mouse-event',(_e,input)=>{if(input.button==='left'&&['mouseDown','mouseUp'].includes(input.type))record(input.type)});return true})()`);
  fs.writeFileSync(path.join(out,'ready-for-cua.json'),JSON.stringify({phase:'planning-held',pid:child.pid,taskId:report.before.taskId})+'\n');
  if(heldCuaMode){
   const releaseType=mode==='cua-held-key'?'keyUp':'mouseUp';
   await waitFor(async()=>{const events=await native('global.cuaHoldEvents');return events.some(e=>e.type===releaseType)},300000);
   await waitFor(()=>fs.existsSync(path.join(out,'cua-hold-observed.json')),300000);
   const events=await native('global.cuaHoldEvents'),downType=mode==='cua-held-key'?'keyDown':'mouseDown';
   const down=events.find(e=>e.type===downType),up=events.find(e=>e.type===releaseType&&e.at>down?.at);
   report.holdEvents=events;assert.ok(down&&up&&up.at-down.at>=1200);report.heldDurationMs=up.at-down.at;
   report.planningDuringHold=plannerTimes.filter(t=>t>=down.at+800&&t<up.at);report.noPlanningDuringHeldInput=report.planningDuringHold.length===0;
   assert.equal(report.noPlanningDuringHeldInput,true);
   assert.equal(down.activity.isInteracting,true);assert.ok(!up.activity.isInteracting);assert.ok(up.activity.lastAt>down.activity.lastAt);
   await delay(Math.max(0,up.at+1000-Date.now()));
   report.planningBeforeReleasedQuiet=plannerTimes.filter(t=>t>=down.at+800&&t<up.activity.lastAt+800);assert.deepEqual(report.planningBeforeReleasedQuiet,[]);
   fs.writeFileSync(path.join(out,'hold-verified.json'),JSON.stringify({phase:'released-no-stale-planning'})+'\n');
  }
  await waitFor(()=>physicalEffects===1,300000);
  afterActivity=await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())');
  assert.ok(afterActivity.sequence>beforeActivity.sequence);assert.equal(afterActivity.origin,'human');
 }
 else if(domUnknownMode){
  const beforeDom=await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())');
  report.beforeUnknownDomActivity=beforeDom;
  report.unknownDomUrl=await native("activityTabs.getActiveTab().view.webContents.getURL()");
  await native("activityTabs.getActiveTab().view.webContents.executeJavaScript(\"document.getElementById('receipt').innerHTML='<section id=panel>PUBLIC_ACTIVITY_RECEIPT</section>';true\")");
  afterActivity=await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())');
  assertSameActivity(afterActivity,beforeDom);assert.equal(await native('activityTabs.getActiveTab().view.webContents.getURL()'),report.unknownDomUrl);
  report.unknownDomWithoutInputOrNavigation=true;report.afterUnknownDomActivity=afterActivity;
 }
 else if(prolongedMode){
  await delay(prolongedWaitMs);
  report.beforeProlongedInput=checkpoint();report.prolongedPendingPlanner=plannerRequests;
  assert.ok(plannerRequests>=2,'The first provider timeout must occur before intervention');
  const first=report.plannerStreams[0];assert.ok(first.closedAt!==null&&first.closedAt-first.requestedAt>=84000);
  report.prolongedDown=await native("(()=>{const c=activityTabs.getActiveTab().view.webContents;c.focus();c.sendInputEvent({type:'keyDown',keyCode:'H'});return activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())})()");
  assert.equal(report.prolongedDown.isInteracting,true);await delay(1250);
  assert.equal((await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())')).isInteracting,true);
  assert.equal(plannerRequests,report.prolongedPendingPlanner);assert.equal(physicalEffects,0);
  report.prolongedRelease=await native("(()=>{activityTabs.getActiveTab().view.webContents.sendInputEvent({type:'keyUp',keyCode:'H'});return activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())})()");
  assert.ok(!report.prolongedRelease.isInteracting);
  await waitFor(()=>report.plannerStreams[report.prolongedPendingPlanner-1].closedAt!==null,4000);
  await waitFor(()=>plannerRequests>report.prolongedPendingPlanner,15000);
  assert.ok(plannerTimes.at(-1)>=report.prolongedRelease.lastAt+800);
  if(prolongedAfterResumeMs){await delay(prolongedAfterResumeMs);report.afterResumeDelayActivity=await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())');assert.equal(plannerRequests,report.prolongedPendingPlanner+1);assert.equal(physicalEffects,0);}
  report.plannerBeforeUserResolution=plannerRequests;
  await native("(async()=>{const c=activityTabs.getActiveTab().view.webContents;const point=await c.executeJavaScript(\"(()=>{const r=document.getElementById('open').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()\");c.focus();c.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});c.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});return true})()");
  await waitFor(()=>physicalEffects===1);afterActivity=await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())');
  report.afterProlongedInput=afterActivity;
  await waitFor(()=>report.plannerStreams[report.plannerBeforeUserResolution-1].closedAt!==null,4000);
 }
 else if(mode==='permission-denied')afterActivity=beforeActivity;
 else if(mode==='planning-admission')afterActivity=report.preparationIntervention.after;
 else if(mode==='execution')afterActivity=report.executionIntervention.after;
 else if(tabSwitchMode){
  assert.equal((await ui(`window.electronBrowser.switchTab(${JSON.stringify(extraTabId)})`)).success,true);
  await waitFor(()=>heldClosed,4000);await delay(400);
  const inactive=checkpoint();report.inactiveCheckpoint=inactive;report.inactivePlannerRequests=plannerRequests;report.inactivePhysicalEffects=physicalEffects;
  report.inactiveActiveTabId=(await ui('window.electronBrowser.getTabList()')).activeTabId;
  assert.equal(report.inactiveActiveTabId,extraTabId);
  report.inactiveWaitUi=await ui(`(()=>{const status=document.querySelector('[role=\"status\"]');return {status:status?.textContent,abortTitle:document.querySelector('.btn-abort')?.getAttribute('title'),abortDisabled:document.querySelector('.btn-abort')?.disabled}})()`);
  assert.match(report.inactiveWaitUi.status,/Aguardando a aba da tarefa|Waiting for the task tab/);
  assert.match(report.inactiveWaitUi.abortTitle,/Parar|Stop/);assert.equal(report.inactiveWaitUi.abortDisabled,false);
  report.inactiveWaitVisible=true;assert.equal(plannerRequests,1);assert.equal(physicalEffects,0);
  if(process.env.OYVYO_WAIT_RENDERER_RELOAD==='1'){
   report.statusBeforeRendererReload=await ui('window.electronBrowser.getAgentStatus()');
   assert.equal(report.statusBeforeRendererReload.busy,true);assert.equal(report.statusBeforeRendererReload.progress.reason,'task_tab_inactive');
   report.beforeReloadWaitEvents=await ui('window.activityWaitEvents');
   await shell.Page.reload();
   await waitFor(()=>ui("typeof window.electronBrowser?.getAgentStatus==='function'&&document.querySelectorAll('.tab-item').length>0"));
   await ui("(()=>{window.activityWaitEvents=[];window.electronBrowser.onAgentStatus(e=>{if(e.progress?.type==='interactionWait')window.activityWaitEvents.push(e);});const b=document.querySelector('.agent-toggle-btn');if(!b.classList.contains('active'))b.click();return true})()");
   await waitFor(()=>ui("document.querySelector('[role=\"status\"]')?.textContent==='Waiting for the task tab'"));
   report.statusAfterRendererReload=await ui('window.electronBrowser.getAgentStatus()');
   assert.deepEqual(report.statusAfterRendererReload,report.statusBeforeRendererReload);
   report.reloadWaitUi=await ui("(()=>{const s=document.querySelector('[role=\"status\"]'),b=document.querySelector('.btn-abort');return {status:s?.textContent,abortTitle:b?.title,abortDisabled:b?.disabled,visible:s?.getBoundingClientRect().height>0}})()");
   assert.equal(report.reloadWaitUi.visible,true);assert.equal(report.reloadWaitUi.abortDisabled,false);assert.match(report.reloadWaitUi.abortTitle,/Stop|Parar/);
   assert.equal(plannerRequests,1);assert.equal(physicalEffects,0);assert.deepEqual(checkpoint().payload.state.budget,report.before.payload.state.budget);
   const waitingCapture=await shell.Page.captureScreenshot({format:'png'});fs.writeFileSync(path.join(out,'renderer-reloaded-wait.png'),Buffer.from(waitingCapture.data,'base64'));
   report.rendererReloadedWait=true;
  }

  assert.deepEqual(inactive.payload.state.budget,report.before.payload.state.budget);report.noPlanningOrActionWhileInactive=true;
  assert.equal((await ui(`window.electronBrowser.switchTab(${JSON.stringify(taskTabId)})`)).success,true);
  afterActivity=await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())');
  assert.equal(afterActivity.sequence,beforeActivity.sequence+2);assert.equal(afterActivity.origin,'unknown');report.selectedTaskTabRestoredByFixture=true;
 }
 else if(backgroundTaskMode){
  if(backgroundWindowMode){
   report.backgroundWindowBeforeInput=await native(`(()=>{const tabs=process.mainModule.require(${tabsModule}),{app,BrowserWindow}=process.mainModule.require('electron'),owner=tabs.getMainWindowRef(${JSON.stringify(extraTabId)}),taskActivity=tabs.getTabInteractionSnapshot(${JSON.stringify(taskTabId)}),otherActivity=tabs.getTabInteractionSnapshot(${JSON.stringify(extraTabId)});app.focus({steal:true});owner.show();owner.focus();tabs.getBrowserTabs().get(${JSON.stringify(extraTabId)}).view.webContents.focus();tabs.getBrowserTabs().get(${JSON.stringify(extraTabId)}).view.webContents.sendInputEvent({type:'keyDown',keyCode:'H'});tabs.getBrowserTabs().get(${JSON.stringify(extraTabId)}).view.webContents.sendInputEvent({type:'keyUp',keyCode:'H'});return {taskWindowId:tabs.getMainWindowRef(${JSON.stringify(taskTabId)})?.id,otherWindowId:owner.id,otherActiveTabId:tabs.getActiveTabIdForWindow('window-'+owner.id),taskActivityBefore:taskActivity,taskActivityAfter:tabs.getTabInteractionSnapshot(${JSON.stringify(taskTabId)}),otherActivityBefore:otherActivity,otherActivityAfter:tabs.getTabInteractionSnapshot(${JSON.stringify(extraTabId)})}})()`);
   report.backgroundWindowBeforeInput.focusedWindowId=await native("process.mainModule.require('electron').BrowserWindow.getFocusedWindow()?.id");
   report.nativeFocusObservable=report.backgroundWindowBeforeInput.focusedWindowId===report.backgroundWindowId;
   assert.equal(report.backgroundWindowBeforeInput.taskWindowId,report.primaryWindowId);
   assert.equal(report.backgroundWindowBeforeInput.otherWindowId,report.backgroundWindowId);
   assert.equal(report.backgroundWindowBeforeInput.otherActiveTabId,extraTabId);
   assert.equal(report.backgroundWindowBeforeInput.taskActivityAfter.sequence,report.backgroundWindowBeforeInput.taskActivityBefore.sequence,'Input in the other window must not invalidate the task document');
   assert.equal(report.backgroundWindowBeforeInput.otherActivityAfter.sequence,report.backgroundWindowBeforeInput.otherActivityBefore.sequence+1,'Input must be attributed to the other window tab');
   assert.equal((await ui('window.electronBrowser.getTabList()')).activeTabId,taskTabId);
  }else{
   assert.equal((await ui(`window.electronBrowser.switchTab(${JSON.stringify(extraTabId)})`)).success,true);
   await waitFor(()=>ui('window.electronBrowser.getTabList()').then(list=>list.activeTabId===extraTabId));
   report.backgroundActiveTabId=(await ui('window.electronBrowser.getTabList()')).activeTabId;
  }
  report.plannerStillPending=Boolean(heldResponse);report.plannerRequestsWhileBackground=plannerRequests;
  report.backgroundUiStatus=await ui(`(()=>{const status=document.querySelector('[role="status"]');return status?.textContent||''})()`);
  if(!backgroundWindowMode)assert.equal(report.backgroundActiveTabId,extraTabId);assert.equal(report.plannerStillPending,true);assert.equal(plannerRequests,1);assert.equal(physicalEffects,0);
  const plannerPrompt=prompts.findLast(p=>p.includes('CURRENT CONTROLS (prioritized by overlap with the task):'));
  const controls=JSON.parse(plannerPrompt.split('\nCURRENT CONTROLS (prioritized by overlap with the task):\n')[1]?.split('\nRECENT ACTION HISTORY:\n')[0]||'""');
  const target=controls.match(/\[(\d+)\] button "Open panel"/);assert.ok(target);
  const response=heldResponse;heldResponse=undefined;response.end(JSON.stringify({message:{content:JSON.stringify({action_type:'click',target_id:+target[1],x:null,y:null,value:null,thought:'Open the public fixture panel',effect_dependency:'independent'})},done:true}));
  await waitFor(()=>physicalEffects===1,10000);await waitFor(async()=>!(await ui('window.electronBrowser.getAgentStatus()')).busy,30000);await waitFor(()=>heldClosed,5000);
  report.taskDispositionAfterEffect=checkpoint().payload.state.disposition;
  afterActivity=await native(`activityTabs.getTabInteractionSnapshot(${JSON.stringify(taskTabId)})`);
  const pageStates=await native(`(async()=>{const tabs=activityTabs.getBrowserTabs();return {task:await tabs.get(${JSON.stringify(taskTabId)}).view.webContents.executeJavaScript("document.querySelector('#receipt')?.textContent"),other:await tabs.get(${JSON.stringify(extraTabId)}).view.webContents.executeJavaScript("document.querySelector('#receipt')?.textContent"),active:activityTabs.getActiveTabId()}})()`);
  report.backgroundPageStates=pageStates;report.taskTargetStayedBound=pageStates.task==='PUBLIC_ACTIVITY_RECEIPT'&&pageStates.other==='Awaiting action';
  report.windowActiveTabAfterTask=backgroundWindowMode?await native(`process.mainModule.require(${tabsModule}).getActiveTabIdForWindow('window-'+${report.backgroundWindowId})`):undefined;
  if(backgroundWindowMode)assert.equal(report.windowActiveTabAfterTask,extraTabId,'Agent work must not change the active tab in the other native window');
  report.focusedWindowAfterTask=backgroundWindowMode?await native("process.mainModule.require('electron').BrowserWindow.getFocusedWindow()?.id"):undefined;
  report.noFocusSteal=backgroundWindowMode?(report.nativeFocusObservable&&report.focusedWindowAfterTask===report.backgroundWindowId?true:null):pageStates.active===extraTabId;
  report.noInteractionFromTabSelection=afterActivity.sequence===beforeActivity.sequence&&afterActivity.origin==='unknown';
  if(backgroundWindowMode){report.sameTaskStayedInOriginalWindow=true;report.otherWindowActivityDidNotInterruptTask=true;report.nativeFocusCouldNotBeAttested=!report.nativeFocusObservable;}
  assert.equal(report.taskTargetStayedBound,true);assert.equal(report.noFocusSteal,true);assert.equal(report.noInteractionFromTabSelection,true);
 }
 else if(chromeInput){
  await native("(()=>{global.chromeFocusEvents=[];const page=activityTabs.getActiveTab().view.webContents;page.on('focus',()=>{if(chromeFocusEvents.length<100)chromeFocusEvents.push({surface:'page',event:'focus',at:Date.now()});});return true})()");
  const sentAt=performance.now();
  report.chromeDown=await native("(()=>{const c=activityTabs.getMainWindowRef(activityTabs.getActiveTabId()).webContents;c.focus();c.sendInputEvent({type:'keyDown',keyCode:'H'});return activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())})()");
  assert.equal(report.chromeDown.isInteracting,true);
  report.chromeFocusAtDown=await native("(()=>{const page=activityTabs.getActiveTab().view.webContents,shell=activityTabs.getMainWindowRef(activityTabs.getActiveTabId()).webContents;return {pageFocused:page.isFocused(),shellFocused:shell.isFocused()}})()");
  assert.equal(report.chromeFocusAtDown.pageFocused,false);
  await waitFor(()=>heldClosed,4000);await delay(1250);
  report.chromeHeld=await native("(()=>{const page=activityTabs.getActiveTab().view.webContents,shell=activityTabs.getMainWindowRef(activityTabs.getActiveTabId()).webContents;return {activity:activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId()),pageFocused:page.isFocused(),shellFocused:shell.isFocused(),pageFocusEvents:global.chromeFocusEvents}})()");
  assert.equal(report.chromeHeld.activity.isInteracting,true);assert.equal(report.chromeHeld.pageFocused,false);assert.deepEqual(report.chromeHeld.pageFocusEvents,[]);report.nativeShellOsFocusEstablished=report.chromeFocusAtDown.shellFocused&&report.chromeHeld.shellFocused;
  assert.equal(plannerRequests,1);assert.equal(physicalEffects,assessmentMode?1:0);assert.deepEqual(checkpoint().payload.state.budget,report.before.payload.state.budget);
  report.noFocusOrMutationWhileChromeHeld=true;report.parentObservedHoldMs=performance.now()-sentAt;assert.ok(report.parentObservedHoldMs>=1250);
  report.chromeHoldUi=await ui("(()=>{const status=document.querySelector('[role=\"status\"]');return {status:status?.textContent,abortDisabled:document.querySelector('.btn-abort')?.disabled}})()");
  assert.match(report.chromeHoldUi.status,/Aguardando sua interação|Waiting for your interaction/);assert.equal(report.chromeHoldUi.abortDisabled,false);
  afterActivity=await native("(()=>{const c=activityTabs.getMainWindowRef(activityTabs.getActiveTabId()).webContents;c.sendInputEvent({type:'keyUp',keyCode:'H'});return activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())})()");
  assert.ok(!afterActivity.isInteracting);assert.ok(afterActivity.idleForMs<100);assert.ok(afterActivity.sequence>beforeActivity.sequence);
  report.chromeRelease=afterActivity;
 }
 else{
 if(unknownActivity){await native("activityTabs.getActiveTab().view.webContents.executeJavaScript(\"location.hash='fixture-intervention'\")");await waitFor(async()=>(await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())')).sequence>beforeActivity.sequence);}
 const injectedActivity=unknownActivity?await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())'):await native(['native-pointer','pointer-planning'].includes(mode)?"(()=>{const c=activityTabs.getActiveTab().view.webContents;c.sendInputEvent({type:'mouseDown',x:20,y:20,button:'left',clickCount:1});c.sendInputEvent({type:'mouseUp',x:20,y:20,button:'left',clickCount:1});return activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())})()":"(()=>{const t=activityTabs.getActiveTab();t.view.webContents.focus();t.view.webContents.sendInputEvent({type:'keyDown',keyCode:'H'});t.view.webContents.sendInputEvent({type:'keyUp',keyCode:'H'});return activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())})()");
 report.injectedActivity=injectedActivity;
 afterActivity=await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())');report.beforeActivity=beforeActivity;report.afterActivity=afterActivity;assert.equal(afterActivity.sequence,beforeActivity.sequence+1);assert.equal(afterActivity.origin,mode==='native-pointer'||unknownActivity?'unknown':'human');
 }
 report.beforeActivity=beforeActivity;report.afterActivity=afterActivity;
 if(mode==='native-scroll'){
  await delay(1000);report.scrollAfterIntervention=await native('activityTabs.getActiveTab().view.webContents.executeJavaScript("window.scrollY")');
  assert.equal(report.scrollAtReturn,2000);assert.equal(report.scrollAfterIntervention,report.scrollAtReturn);report.noBrowserOwnedScrollAfterIntervention=true;
 }
 if(mode==='cua-intervention'){
  await waitFor(()=>heldClosed,4000);
  const after=await waitFor(()=>{const candidate=checkpoint();const resumed=candidate.taskId===report.before.taskId&&candidate.payload.history.observation_generation>report.before.payload.history.observation_generation&&candidate.payload.history.user_assisted===true&&candidate.payload.state.budget.planning_used>report.before.payload.state.budget.planning_used;return resumed&&['completed','suspended'].includes(candidate.payload.state.disposition)?candidate:null;},15000);
  assert.equal(after.taskId,report.before.taskId);assert.ok(after.payload.history.observation_generation>report.before.payload.history.observation_generation);
  assert.equal(after.payload.history.user_assisted,true);assert.equal(after.payload.state.budget.action_used,report.before.payload.state.budget.action_used);
  assert.ok(after.payload.state.budget.planning_used>report.before.payload.state.budget.planning_used);
  assert.equal(after.payload.state.budget.action_limit,report.before.payload.state.budget.action_limit);assert.equal(after.payload.state.budget.planning_limit,report.before.payload.state.budget.planning_limit);
  assert.equal(physicalEffects,1);assert.ok(plannerRequests>=2);assert.ok(afterActivity.sequence>beforeActivity.sequence);assert.equal(afterActivity.origin,'human');
  const receipt=await native('activityTabs.getActiveTab().view.webContents.executeJavaScript("document.querySelector(\'#receipt\')?.textContent")');assert.equal(receipt,'PUBLIC_ACTIVITY_RECEIPT');
  await waitFor(async()=>(await ui('window.electronBrowser.getAgentStatus()')).busy===false);
  report.after=after;report.sameTaskAutomaticResume=true;report.budgetNeverReset=true;report.cuaInputObservedAsHuman=true;report.plannerResponseInvalidated=true;report.pageReceiptAfterHumanInput=receipt;
  report.deliveryCompleted=after.payload.state.disposition==='completed';report.deliveryNotAttested=!report.deliveryCompleted;
  if(!report.deliveryCompleted){assert.equal(after.payload.state.disposition,'suspended');assert.equal(after.payload.state.last_delivery,'pending');report.safelySuspendedAfterResume=true;}
 }else if(cuaMode||prolongedMode||domUnknownMode){
  await waitFor(()=>heldClosed,4000);await waitFor(()=>checkpoint().payload.state.disposition==='completed',15000);
  const after=checkpoint();assert.equal(after.taskId,report.before.taskId);assert.ok(['completed','suspended'].includes(after.payload.state.disposition));assert.ok(after.payload.history.observation_generation>report.before.payload.history.observation_generation);
  assert.equal(after.payload.state.budget.action_used,0);assert.equal(report.before.payload.state.budget.action_used,0);
  assert.equal(after.payload.state.budget.action_limit,report.before.payload.state.budget.action_limit);assert.equal(after.payload.state.budget.planning_limit,report.before.payload.state.budget.planning_limit);
  assert.equal(physicalEffects,domUnknownMode?0:1);assert.equal((await ui('window.electronBrowser.getAgentStatus()')).busy,false);
  assert.equal((await ui('window.electronBrowser.listOperationalRecoveryTasks()')).entries.some(e=>e.task_id===after.taskId),false);
  assert.equal(after.payload.history.user_assisted,!domUnknownMode);report.after=after;report.plannerStreamClosed=true;report.sameTaskAutomaticResume=true;if(domUnknownMode)report.unknownDomResolvedGoalWithoutAgentAction=true;else report.userResolvedGoalWithoutAgentAction=true;report.budgetNeverReset=true;report.durableRendererDelivery=true;
  if(cuaMode){fs.writeFileSync(path.join(out,'delivery-ready-for-cua.json'),JSON.stringify({phase:'delivered',taskId:after.taskId})+'\n');
  await waitFor(()=>fs.existsSync(path.join(out,'cua-finish.json')),300000);}
 }
 else if(backgroundTaskMode){
  const after=checkpoint();assert.equal(after.taskId,report.before.taskId);assert.ok(after.payload.history.observation_generation>report.before.payload.history.observation_generation);
  assert.equal(after.payload.state.budget.action_used,1);assert.equal(after.payload.state.budget.action_limit,report.before.payload.state.budget.action_limit);assert.equal(after.payload.state.budget.planning_limit,report.before.payload.state.budget.planning_limit);
  assert.ok(after.payload.state.budget.planning_used>=report.before.payload.state.budget.planning_used);assert.equal(plannerRequests,1);assert.equal(physicalEffects,1);
  assert.equal((await ui('window.electronBrowser.getAgentStatus()')).busy,false);
  assert.equal(after.payload.history.user_assisted,false);report.after=after;report.sameTaskContinuedInBackground=true;report.budgetNeverReset=true;report.noInteractionWaitForForeground=true;
  report.interactionWaitEvents=await ui('window.activityWaitEvents');assert.equal(report.interactionWaitEvents.some(e=>e.progress.reason==='task_tab_inactive'&&e.progress.waiting===true),false);
 }
 else if(taskMode){
  if(mode!=='execution'&&mode!=='planning-admission'&&!permissionDeniedMode){
   await waitFor(()=>heldClosed,4000);
   if(assessmentMode)report.assessmentStreamClosed=true;else report.plannerStreamClosed=true;
  }
  const interventionModes=['planning','execution','assessment-effect','assessment-completion'];
  const terminal=await waitFor(()=>{
   const candidate=checkpoint();
   if(permissionDeniedMode)return candidate.taskId===report.before.taskId&&['completed','suspended','failed'].includes(candidate.payload.state.disposition)?candidate:null;
   const expectedActions=mode==='execution'?2:1;
   const resumed= candidate.payload.state.budget.action_used===expectedActions &&
    candidate.payload.history.observation_generation>report.before.payload.history.observation_generation;
   return resumed&&['completed','suspended'].includes(candidate.payload.state.disposition)?candidate:null;
  },15000);
  const after=terminal;
  assert.equal(after.taskId,report.before.taskId);
  if(permissionDeniedMode){
   assert.equal(after.payload.state.disposition,'failed');
   assert.ok(after.payload.history.observation_generation>=report.before.payload.history.observation_generation);
   assert.ok(after.payload.state.budget.action_used<=report.before.payload.state.budget.action_used);
   assert.ok(after.payload.state.budget.planning_used>=report.before.payload.state.budget.planning_used);
   report.permissionDenialTerminalWithoutRetry=true;
  }else{
   assert.ok(after.payload.history.observation_generation>report.before.payload.history.observation_generation);
   assert.equal(after.payload.state.budget.action_used,mode==='execution'?2:1);
   assert.ok(assessmentMode?after.payload.state.budget.planning_used>=report.before.payload.state.budget.planning_used:after.payload.state.budget.planning_used>report.before.payload.state.budget.planning_used);
  }
  assert.equal(after.payload.state.budget.action_limit,report.before.payload.state.budget.action_limit);
  assert.equal(after.payload.state.budget.planning_limit,report.before.payload.state.budget.planning_limit);
  if(mode==='planning')assert.ok(plannerRequests>=2&&plannerRequests<=6);
  else if(mode==='execution')assert.ok(plannerRequests>=2&&plannerRequests<=6);
  else assert.equal(plannerRequests,assessmentMode||mode==='planning-admission'||permissionDeniedMode?1:2);
  assert.equal(physicalEffects,permissionDeniedMode?0:1);
  await waitFor(async()=>{
   const status=await ui('window.electronBrowser.getAgentStatus()');
   return status.busy===false?status:null;
  },5000);
  if(permissionDeniedMode){const deniedUi=await ui(`(()=>{const outcome=document.querySelector('[data-task-outcome]');const message=outcome?.parentElement?.innerText||'';return {outcome:outcome?.getAttribute('data-task-outcome')||null,clearReply:message.includes('A autorização solicitada foi negada.')&&message.includes('Nenhuma ação foi executada.')}})()`);assert.equal(deniedUi.outcome,'permission_denied');assert.equal(deniedUi.clearReply,true);report.permissionDenialExplainedInChat=true;}
  assert.equal(after.payload.history.user_assisted,afterActivity.origin==='human');
  report.after=after;report.sameTaskAutomaticResume=!permissionDeniedMode;report.budgetNeverReset=true;report.deliveryCompleted=after.payload.state.disposition==='completed';
  if(after.payload.state.disposition==='suspended'){
   assert.ok(permissionDeniedMode||interventionModes.includes(mode),'Only intervention-stage diagnostics may accept a suspended post-resume task');
   if(!permissionDeniedMode)assert.ok(['pending','uncertain'].includes(after.payload.state.last_delivery));
   report.suspendedAfterVerifiedResume=!permissionDeniedMode;
   if(permissionDeniedMode){report.permissionDeniedSafely=true;report.noFormSubmission=submissions===0;}
   if(mode==='planning'&&after.payload.state.last_delivery==='uncertain')report.independentCompletionReviewUnqualified=true;
  }else{
   assert.equal((await ui('window.electronBrowser.listOperationalRecoveryTasks()')).entries.some(e=>e.task_id===after.taskId),false);
   const finalActivity=await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())');assertSameActivity(finalActivity,afterActivity);report.finalActivity=finalActivity;report.durableRendererDelivery=true;
  }
  report.ownPhysicalPointerNotIntervention=true;
  if(mode==='permission-denied'){
   report.permissionDecisions=await ui('window.activityApprovals');assert.equal(report.permissionDecisions.length,1);assert.equal(report.permissionDecisions[0].approved,false);assert.equal(report.permissionDecisions[0].risk,'sensitive');
   assert.deepEqual(presses,[]);assert.deepEqual(effectControls,[]);assert.equal(submissions,0);report.denialHadNoBrowserEffect=true;
  }
  else if(mode==='execution'){assert.deepEqual(presses,['confirm']);assert.deepEqual(effectControls,['confirm']);report.originalPressPrevented=true;}
  else if(assessmentMode){report.assessmentCancelledBeforeReobservation=true;report.noAdditionalActionAfterIntervention=true;}
  else if(mode==='planning-admission'){assert.ok(report.firstPlannerCheckpoint.payload.history.observation_generation>report.before.payload.history.observation_generation);report.oldPlanningNeverAdmitted=true;}
  else report.originalPlanningCancelledBeforeAction=true;
  if(!assessmentMode)report.freshActionAfterIntervention=true;
 }else{assert.equal(physicalEffects,0);
  const checks=await native(`(async()=>{
   const press={type:'mousePressed',x:10.25,y:10.75,button:'left',clickCount:1},release={...press,type:'mouseReleased'};
   const blocked=async operation=>{try{await operation();return false}catch(e){if(e.name!=='AgentInputInterruptedError')throw e;return true}};
   let cleanup=false,duplicateCleanup=false;
   if(${JSON.stringify(mode)}==='native-held-pointer'){await pointerProbeInput.dispatchMouseEvent(release);cleanup=true;duplicateCleanup=await blocked(()=>pointerProbeInput.dispatchMouseEvent(release));}
   return {cleanup,duplicateCleanup,old:await blocked(()=>pointerProbeInput.dispatchMouseEvent(press)),fresh:await blocked(()=>pointerProbeAdapter.captureInputSession().insertText({text:'PUBLIC_UNSENT'})),direct:await blocked(()=>pointerProbeAdapter.Input.dispatchMouseEvent(press))};
  })()`);
  report.inputBlockedAfterIntervention=checks;
  assert.equal(checks.old,true);assert.equal(checks.fresh,true);assert.equal(checks.direct,true);
  if(mode==='native-held-pointer'){assert.equal(checks.cleanup,true);assert.equal(checks.duplicateCleanup,true);report.ownedReleaseOnceAfterIntervention=true;}
  report.inputBlockedAfterIntervention=checks;assertSameActivity(await native('activityTabs.getTabInteractionSnapshot(activityTabs.getActiveTabId())'),afterActivity);
  const scripts=await native(`(async()=>{let blocked=false;try{await pointerProbeAdapter.Runtime.evaluate({expression:"document.body.dataset.staleAgentMutation='yes';document.querySelector('#open').focus()",returnByValue:true})}catch(e){if(e.name!=='AgentInputInterruptedError')throw e;blocked=true}return {blocked,mutated:await activityTabs.getActiveTab().view.webContents.executeJavaScript("document.body.dataset.staleAgentMutation==='yes'")}})()`);
  report.scriptMutationBlocked=scripts;assert.equal(scripts.blocked,true);assert.equal(scripts.mutated,false);
  const navigationBlocked=await native(`(async()=>{try{await pointerProbeAdapter.Page.navigate({url:${JSON.stringify(url+'#stale-agent-navigation')}});return false}catch(e){if(e.name!=='AgentInputInterruptedError')throw e;return true}})()`);
  report.navigationBlocked=navigationBlocked;assert.equal(navigationBlocked,true);
  await native('(async()=>{endActivityInner();endActivityInner();endActivityOuter();await pointerProbeAdapter.close();return true})()');if(mode==='native-pointer')report.unmatchedNativePointerRecordedUnknownDuringAgentScope=true;else report.nativeKeyboardNotSuppressedByNestedAgentScopes=true;}
 const capture=await shell.Page.captureScreenshot({format:'png'});fs.writeFileSync(path.join(out,'result.png'),Buffer.from(capture.data,'base64'));
 if(process.env.OYVYO_OBSERVATION_DIAGNOSTICS==='1')report.observationDiagnostics=await native('global.observationDiagnostics');
 if(process.env.OYVYO_SANITIZATION_DIAGNOSTICS==='1')report.sanitizationDiagnostics=await native('global.sanitizationDiagnostics');
 if(backgroundWindowMode){
  report.cleanupBackgroundWindow=await native(`(()=>{const tabs=process.mainModule.require(${tabsModule}),other=tabs.getMainWindowRef(${JSON.stringify(extraTabId)}),target='window-'+${report.primaryWindowId},moved=tabs.transferTabToWindow(${JSON.stringify(extraTabId)},target);if(!moved)return {moved:false};other.close();return {moved:true,closedWindowId:other.id}})()`);
  assert.equal(report.cleanupBackgroundWindow.moved,true);
  await waitFor(()=>native(`process.mainModule.require('electron').BrowserWindow.fromId(${report.backgroundWindowId})===null`));
 }
 await inspector.close();inspector=null;
 if(tabSwitchMode||heldCuaMode||chromeInput&&mode!=='execution'){
  report.interactionWaitEvents=[...(report.beforeReloadWaitEvents??[]),...await ui('window.activityWaitEvents')];
  const reason=tabSwitchMode?'task_tab_inactive':'native_input_active';
  const relevant=report.interactionWaitEvents.filter(e=>e.progress.reason===reason);
  assert.ok(relevant.some(e=>e.progress.waiting===true));assert.ok(relevant.some(e=>e.progress.waiting===false));
  assert.ok(relevant.every(e=>e.busy===true&&e.progress.taskId===report.before.taskId&&Number.isSafeInteger(e.progress.objectiveRevision)&&Number.isSafeInteger(e.progress.generation)));
  report.correlatedWaitAndResume=true;
 }
 const exited=new Promise(r=>child.once('exit',(code,signal)=>r({code,signal})));await ui('window.electronBrowser.closeWindow()').catch(()=>{});let timer;const exit=await Promise.race([exited,new Promise(r=>{timer=setTimeout(()=>r(null),15000)})]);clearTimeout(timer);assert.deepEqual(exit,{code:0,signal:null});child=null;assert.ok(!rows().some(r=>r.pid===sidecarPid));sidecarPid=undefined;report.cleanShutdown=true;report.passed=true;
}catch(error){try{if(inspector)report.assessmentDiagnostics=await native('global.heldAssessmentDiagnostics')}catch{}try{report.chatOutcome=await ui('window.activityResult');report.finalAgentStatus=await ui('window.electronBrowser.getAgentStatus()')}catch{}report.failure=String(error.stack||error);process.exitCode=1;console.error(report.failure);try{report.failedCheckpoint=checkpoint()}catch{}}
finally{report.frozenInputsUnchanged=Object.entries(report.frozenSha256).every(([f,h])=>sha(f)===h);if(!report.frozenInputsUnchanged){report.passed=false;process.exitCode=1;}try{if(inspector&&process.env.OYVYO_OBSERVATION_DIAGNOSTICS==='1')report.observationDiagnostics=await native('global.observationDiagnostics')}catch{}try{if(inspector&&process.env.OYVYO_SANITIZATION_DIAGNOSTICS==='1')report.sanitizationDiagnostics=await native('global.sanitizationDiagnostics')}catch{}try{report.permissionDecisions=await ui('window.activityApprovals')}catch{}report.presses=presses;report.effectControls=effectControls;report.physicalEffects=physicalEffects;report.submissions=submissions;report.plannerRequests=plannerRequests;report.plannerTimes=plannerTimes;report.plannerStreamClosed=heldClosed;fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');fs.writeFileSync(path.join(out,'app.log'),logs.join(''));fs.writeFileSync(path.join(out,'fixture-prompts.json'),JSON.stringify(prompts,null,2)+'\n');const dir=path.join(root,'logs');if(fs.existsSync(dir))fs.writeFileSync(path.join(out,'app-diagnostics.json'),JSON.stringify(fs.readdirSync(dir).flatMap(n=>fs.readFileSync(path.join(dir,n),'utf8').split('\n').filter(Boolean).map(v=>JSON.parse(v))),null,2)+'\n');await inspector?.close().catch(()=>{});await shell?.close().catch(()=>{});if(child&&child.exitCode===null&&child.signalCode===null){const done=new Promise(r=>child.once('exit',r));child.kill('SIGKILL');await done;}if(sidecarPid){const row=rows().find(r=>r.pid===sidecarPid);if(row?.command.includes(binary))process.kill(sidecarPid,'SIGKILL');}heldResponse?.destroy();server?.closeAllConnections();if(server)await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});console.log(JSON.stringify({passed:report.passed,mode,failure:report.failure,acceptance:report.acceptance}));}
})();

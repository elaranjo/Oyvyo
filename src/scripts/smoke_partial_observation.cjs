/* Actual Chromium/CDP/observation/runtime/SDK/Rust and DecisionGate policy.
 * Semantic assessor and Laya outputs are controlled fixtures, no real weights.
 * Two accepted uncertain assessments, one explicit read, duplicate read refused,
 * then controlled cancellation after its strategy ACK, before planning/input. */
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const kind=process.env.OYVYO_PARTIAL_CASE,out=process.env.OYVYO_PARTIAL_REPORT_DIR,binary=process.env.OYVYO_SIDECAR_PATH;
assert.ok(['inaccessible','virtualized','text-limit'].includes(kind));assert.ok(out&&!fs.existsSync(out));assert.ok(binary&&fs.existsSync(binary));fs.mkdirSync(out,{recursive:true});
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const modules=['core/browser_manager','core/browser_task_runtime','core/rust_sidecar_client','core/verification_evidence','core/agent_page_content','ai/page_understanding_service','ai/decision_gate','security/agent_diagnostics'];
const inputs=[__filename,binary,...modules.flatMap(m=>['src/'+m+'.ts','dist/'+m+'.js']),'crates/oyvyo-agent-sidecar/src/main.rs'];
const report={passed:false,kind,actualChromiumRuntimeSdkRust:true,actualDecisionGatePolicy:true,syntheticLayaAndAssessor:true,realModelInference:false,mainChatUi:false,acceptance:'not-attested',assessments:[],observations:[],triage:[],planningCalls:0,inputCalls:0,screenshotCalls:0,strategyAfterDuplicateRead:false,fixtureErrors:[],frozenSha256:Object.fromEntries(inputs.map(p=>[p,sha(p)]))};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-partial-observation-'));app.setPath('userData',temp);
const {BrowserManager}=require('../../dist/core/browser_manager'),{RustSidecarClient}=require('../../dist/core/rust_sidecar_client'),{runBrowserTask}=require('../../dist/core/browser_task_runtime');
const {PageUnderstandingService}=require('../../dist/ai/page_understanding_service'),{VisualPerceptionLayer}=require('../../dist/ai/visual_perception'),{DecisionGate}=require('../../dist/ai/decision_gate');
const {windowContextRegistry}=require('../../dist/profiles/window_context_registry'),{appendSanitizedDiagnostic}=require('../../dist/security/agent_diagnostics');
const goal='Inspect the full public catalog total using only actually observed evidence. '.repeat(35)+'FINAL CONSTRAINT: missing or omitted rows do not mean zero; do not submit, export or invent a total. 🦜';
const limitation={inaccessible:'inaccessible_frames',virtualized:'possible_virtualization','text-limit':'text_limit'}[kind];
const preview='<h1>Public catalog preview</h1><p>The complete catalog total is not represented by this loaded subset.</p>';
const extra=kind==='inaccessible'?'<iframe sandbox srcdoc="<p>Public frame with inaccessible document</p>"></iframe>':kind==='virtualized'?'<section id="rows" style="height:70px;overflow:auto;position:relative"><div style="height:3000px"></div><div id="window" style="position:absolute;top:0"></div></section><script>const catalog=Array.from({length:100},(_,i)=>i+1);window.__catalogCount=catalog.length;const panel=document.getElementById("rows"),view=document.getElementById("window");function render(){const start=Math.floor(panel.scrollTop/30);view.style.top=(start*30)+"px";view.innerHTML=catalog.slice(start,start+4).map((value,i)=>"<p class=virtual-row>Public row "+(start+i+1)+": "+value+"</p>").join("");}panel.onscroll=render;render();</script>':'<pre>'+('Public catalog material; this excerpt does not establish the full total.\n'.repeat(8000))+'</pre>';
const html='<!doctype html><meta charset="utf-8"><title>Public partial catalog</title>'+preview+extra;
let win,manager,client,server,deadline,cancelled=false,taskId;
const events=[];
(async()=>{try{
 await app.whenReady();deadline=setTimeout(()=>{report.deadlineExpired=true;cancelled=true;},45000);
 server=http.createServer((req,res)=>{assert.equal(req.method,'GET');res.setHeader('content-type','text/html; charset=utf-8');res.end(html);});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 win=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false,partition:'private-partial-observation'}});
 const profile={id:'partial-profile',partition:'private-partial-observation',status:'active',name:'Synthetic',isDefault:false};windowContextRegistry.bindWindow(win,profile);assert.ok(windowContextRegistry.activateWindow(win,profile));await win.loadURL(`http://127.0.0.1:${server.address().port}/`);
 if(kind==='virtualized'){report.catalogRows=await win.webContents.executeJavaScript('window.__catalogCount');report.renderedRows=await win.webContents.executeJavaScript('document.querySelectorAll(\".virtual-row\").length');assert.equal(report.catalogRows,100);assert.equal(report.renderedRows,4);}
 await win.webContents.executeJavaScript('window.__inputEvents=[];for(const type of ["scroll","wheel","input","keydown","click"])document.addEventListener(type,()=>window.__inputEvents.push(type),true);true');
 manager=new BrowserManager({maxConnectAttempts:1});const scope={profileId:profile.id,tabId:'partial-tab'};assert.ok(await manager.attachToWebContents(win.webContents,scope.tabId));
 manager.captureScreenshot=async()=>{report.screenshotCalls++;throw new Error('No image requested');};
 client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:path.join(temp,'sidecar'),OYVYO_MODELS_DIR:path.join(temp,'uninstalled-models')}});await client.start();
 const start=client.startTask.bind(client);client.startTask=async(id,...args)=>{taskId=id;return start(id,...args);};
 const observe=client.observeTask.bind(client);client.observeTask=async(id,value)=>{assert.ok(value.content.limitations.includes(limitation));const ack=await observe(id,value);report.observations.push({generation:ack.generation,selection:value.content.selection,documentSha256:value.content.document_sha256,limitations:value.content.limitations,omittedFields:value.content.omitted_fields});return ack;};
 const assess=client.assessTaskCompletion.bind(client);client.assessTaskCompletion=async value=>{assert.equal(value.status,'uncertain');assert.equal(value.completed,false);assert.equal(value.nextRequirement.kind,'observation');const ack=await assess(value);assert.equal(ack.status,'uncertain');assert.equal(ack.completed,false);report.assessments.push({generation:value.generation,status:ack.status,completed:ack.completed});assert.ok(report.assessments.length<=2);return ack;};
 const strategy=client.setTaskStrategy.bind(client);client.setTaskStrategy=async(...args)=>{const result=await strategy(...args);if(report.assessments.length===2){report.strategyAfterDuplicateRead=true;cancelled=true;}return result;};
 client.nextTaskAction=async()=>{report.planningCalls++;throw new Error('Controlled fixture must stop before planning');};
 const gate=new DecisionGate({model:'controlled-laya',version:'fixture',decide:async request=>{
  if(request.gate==='completion-triage'){assert.equal(request.state.objective,goal);assert.equal(request.state.expectedDeliverable,goal);const page=JSON.parse(request.state.page);assert.ok(page.content.limitations.includes(limitation));assert.equal(request.state.acceptedEffects.totalAccepted,0);}
  const [key,q]=Object.entries(request.questions)[0],options=Object.keys(q.options),choice=options.includes('structured_sufficient')?'structured_sufficient':options[0];
  return{model:'controlled-laya',version:'fixture',latencyMs:0,answers:{[key]:{type:'choice',choice,confidence:1,probabilities:Object.fromEntries(options.map(o=>[o,o===choice?1:0]))}}};
 }},{mode:'active',onEvent:e=>report.triage.push({gate:e.gate,applied:e.applied,reason:e.reason,proposedBranch:e.proposedBranch,effectiveBranch:e.effectiveBranch})});
 let mode='USER';const result=await runBrowserTask({instruction:goal,browserScope:scope,sidecar:client,
  reasoning:{provider:'embedded',listModels:async()=>[],generate:async()=>{throw new Error('Unexpected text planning');},chat:async request=>{try{
   const prompt=request.messages.map(m=>String(m.content)).join('\n');assert.ok(prompt.startsWith('TASK COMPLETION ASSESSMENT'));assert.ok(prompt.includes('Original objective: '+goal));const page=JSON.parse(prompt.match(/CURRENT PAGE \(reference page_after\): (.*)/)[1]);assert.ok(page.content.limitations.includes(limitation));assert.equal(page.summaryCoverage.omittedEvidenceIsNotAbsence,true);
   return{response:JSON.stringify({answer:null,status:'uncertain',completed:false,quote:null,confidence:1,evidence:['page_after'],explanation:'The supplied partial source cannot establish the complete public catalog total.',next_requirement:{kind:'observation',missing_delivery:'Complete public catalog total evidence',next_step:'Read complete public catalog evidence beyond the loaded subset'}})};
  }catch(error){report.fixtureErrors.push(error.message);throw error;}}},
  deps:{browserManager:manager,pageUnderstanding:new PageUnderstandingService(manager),decisionGate:gate,aiControl:{getMode:()=>mode,setMode:m=>{mode=m;}},actionAgent:{visualPerception:new VisualPerceptionLayer(manager),execute:async()=>{report.inputCalls++;throw new Error('No input expected');}},log:e=>{events.push(e);appendSanitizedDiagnostic(path.join(out,'session.jsonl'),e);},isCancelled:()=>cancelled}});
 report.runtimeResult=result;assert.equal(result.success,false);assert.equal(report.assessments.length,2);assert.equal(report.observations.length,2);assert.equal(report.observations[1].selection,'requested_evidence');assert.equal(report.observations[0].documentSha256,report.observations[1].documentSha256);assert.ok(report.strategyAfterDuplicateRead);
 assert.equal(events.filter(e=>e.event==='agent-additional-evidence-read-requested').length,1);assert.equal(events.filter(e=>e.event==='rust-task-completion-assessed'&&e.completed===false&&e.status==='uncertain').length,2);
 const triage=report.triage.filter(e=>e.gate==='completion-triage');assert.equal(triage.length,2);assert.ok(triage.every(e=>!e.applied&&e.reason==='advisory'&&e.proposedBranch==='structured_sufficient'));
 assert.equal(report.planningCalls,0);assert.equal(report.inputCalls,0);assert.equal(report.screenshotCalls,0);assert.deepEqual(report.fixtureErrors,[]);
 report.inputEvents=await win.webContents.executeJavaScript('window.__inputEvents');assert.deepEqual(report.inputEvents,[]);report.finalScrollY=await win.webContents.executeJavaScript('scrollY');assert.equal(report.finalScrollY,0);
 const state=await client.getTaskState(taskId);report.finalTaskState={status:state.status,stepCount:state.step_count};assert.equal(state.status,'Cancelled');assert.equal(state.step_count,0);report.passed=true;
 }catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 clearTimeout(deadline);await client?.stop(1500).catch(()=>{});await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();if(server?.listening)await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});report.closedAndCleaned=true;
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,kind,error:report.error,assessments:report.assessments.length,observations:report.observations.length}));app.exit(report.passed?0:1);
 }})();

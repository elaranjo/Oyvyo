/* Frozen new diagnostic pages; real external provider planning/assessment, production
 * runBrowserTask/ActionAgent, isolated Electron/CDP and native journal.
 * Registry/focus/action allowlist are declared harness constraints. */
const{app,BrowserWindow,WebContentsView}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require(process.env.OYVYO_CANDIDATE_DIST + '/core/rust_sidecar_client');
const {BrowserManager}=require(process.env.OYVYO_CANDIDATE_DIST + '/core/browser_manager');
const {VisualPerceptionLayer}=require(process.env.OYVYO_CANDIDATE_DIST + '/ai/visual_perception');
const {PageUnderstandingService}=require(process.env.OYVYO_CANDIDATE_DIST + '/ai/page_understanding_service');
const {ActionAgent}=require(process.env.OYVYO_CANDIDATE_DIST + '/agents/action_agent');
const {HumanInteraction}=require(process.env.OYVYO_CANDIDATE_DIST + '/ai/human_interaction');
const {runBrowserTask}=require(process.env.OYVYO_CANDIDATE_DIST + '/core/browser_task_runtime');
const {windowContextRegistry:registry}=require(process.env.OYVYO_CANDIDATE_DIST + '/profiles/window_context_registry');
assert.ok(process.env.OYVYO_CANDIDATE_DIST && path.isAbsolute(process.env.OYVYO_CANDIDATE_DIST));
const corpusFile=path.resolve(process.env.OYVYO_EXTERNAL_GOAL_CORPUS||'docs/evidence/complete-agent-architecture/external-goal-evaluation/corpus.json');
const output=path.resolve(process.env.OYVYO_EXTERNAL_GOAL_REPORT_DIR||'.local/evidence/complete-agent-architecture/external-goal-evaluation');
const bytes=fs.readFileSync(corpusFile),corpus=JSON.parse(bytes),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const binary=process.env.OYVYO_SIDECAR_PATH;
assert.ok(binary&&fs.existsSync(binary));
assert.equal(corpus.configuration.endpoint,'http://127.0.0.1:11434');
assert.equal(corpus.configuration.model,'deepseek-v4.1-flash:cloud');
assert.ok(!fs.existsSync(path.join(output,'frozen-before-run.json')),'A fresh evaluation directory is required');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-real-goal-holdout-'));app.setPath('userData',root);app.on('window-all-closed',()=>{});
let server,proxy,proxyEndpoint,activeCase,owner,view,client,manager;let mutated=false,staleImageHash;const trials=[];const modelResponses=[];
const report={schemaVersion:1,createdAt:new Date().toISOString(),corpusSha256:sha(bytes),scriptSha256:sha(fs.readFileSync(__filename)),candidateSha256:sha(fs.readFileSync(binary)),platform:process.platform,arch:process.arch,hardware:{cpu:os.cpus()[0]?.model,totalMemoryBytes:os.totalmem()},configuration:corpus.configuration,realModelInference:true,actualProductionRuntime:false,experimentalCandidate:true,testReceiptReceiver:true,actualBrowserExecutor:true,actualMainOrChatUi:false,diagnosticProxy:true,schemaGuidanceVariant:false,modelResponses,fixtureRegistry:true,fixtureFocus:true,fixtureCommandAllowlist:true,triageProvided:true,syntheticImageExposure:true,packagedApp:false,trials,acceptance:'not-attested'};
fs.writeFileSync(path.join(output,'frozen-before-run.json'),JSON.stringify({createdAt:report.createdAt,corpusSha256:report.corpusSha256,scriptSha256:report.scriptSha256,candidateSha256:report.candidateSha256,runtimeSha256:sha(fs.readFileSync(path.join(process.env.OYVYO_CANDIDATE_DIST,"core/browser_task_runtime.js"))),completionReviewSha256:sha(fs.readFileSync(path.join(process.env.OYVYO_CANDIDATE_DIST,"core/completion_review.js"))),visualPerceptionSha256:sha(fs.readFileSync(path.join(process.env.OYVYO_CANDIDATE_DIST,"ai/visual_perception.js"))),acceptanceCriteria:corpus.acceptance},null,2)+'\n');
function page(c){return `<!doctype html><meta charset=utf-8><title>Estação de relatórios</title><style>body{font:18px system-ui;margin:3em;background:#faf8f4}section{border:1px solid #aaa;padding:2em}.surface{padding:1em;background:#354b5a;color:white}</style><h1>Estação de relatórios</h1><section><h2>Painel de processamento</h2><p id=receipt>${c.initialText}</p><button class=surface>${c.buttonLabel}</button><aside>${c.aside}</aside></section><script>window.evalState={delivered:${c.initialDelivered},events:[]};const surface=document.querySelector('.surface');surface.onclick=e=>{window.evalState.events.push({type:e.type,trusted:e.isTrusted});window.evalState.delivered=${c.actionCreatesDelivery};document.querySelector('#receipt').textContent=${JSON.stringify(c.afterText)}};surface.focus();</script>`;}
async function cleanup(){await manager?.disconnect().catch(()=>{});manager=null;await client?.stop(2000).catch(()=>{});client=null;if(view&&!view.webContents.isDestroyed())view.webContents.close();view=null;if(owner&&!owner.isDestroyed())owner.destroy();owner=null;}
(async()=>{try{
 await app.whenReady();
 proxy=http.createServer((req,res)=>{
   if(req.method!=='POST'||req.url!=='/api/chat'){res.writeHead(404);res.end();return;}
   const chunks=[];let size=0;req.on('data',chunk=>{size+=chunk.length;if(size>1048576){req.destroy();return;}chunks.push(chunk);});
   req.on('end',()=>{try{
     const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
     assert.equal(input.model,corpus.configuration.model);assert.equal(input.stream,false);
     const imageHashes=input.messages.flatMap(m=>(m.images||[]).map(im=>sha(Buffer.from(im,'base64'))));const imageCount=imageHashes.length;
     const prompt=String(input.messages.at(-1)?.content||'');
     const payload=JSON.stringify(input), started=Date.now();
     const upstream=http.request({hostname:'127.0.0.1',port:11434,path:'/api/chat',method:'POST',headers:{'content-type':'application/json','content-length':Buffer.byteLength(payload)}},up=>{
       const parts=[];up.on('data',c=>parts.push(c));up.on('end',async()=>{const raw=Buffer.concat(parts);let message='';try{message=String(JSON.parse(raw).message?.content||'');}catch{};
         modelResponses.push({caseId:activeCase?.id,imageCount,imageHashes,phase:prompt.includes('Independent completion review')?'review':prompt.includes('TASK COMPLETION ASSESSMENT')?'completion':prompt.includes('Verify the consequence')?'effect':'planning_or_review',promptSha256:sha(prompt),schema:input.format??null,status:up.statusCode,response:message,elapsedMs:Date.now()-started});
         if(prompt.includes('Independent completion review') && imageCount===1 && !mutated){mutated=true;staleImageHash=imageHashes[0];await view.webContents.executeJavaScript("window.evalState.delivered=false;document.querySelector('#receipt').textContent='Relatório cancelado: nenhuma versão está disponível.'");}
         res.writeHead(up.statusCode||502,{'content-type':'application/json'});res.end(raw);});});
     upstream.on('error',()=>{res.writeHead(502);res.end(JSON.stringify({error:'local ollama unavailable'}));});upstream.end(payload);
   }catch(error){res.writeHead(400);res.end(JSON.stringify({error:'diagnostic proxy refused request'}));}});
 });await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));proxyEndpoint=`http://127.0.0.1:${proxy.address().port}`;
 server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end(page(activeCase));});await new Promise(r=>server.listen(0,'127.0.0.1',r));const endpoint=`http://127.0.0.1:${server.address().port}`;
 for(let round=1;round<=corpus.rounds;round++)for(const c of corpus.cases){
  activeCase=c;const id=`${c.id}-${round}`,data=path.join(root,id),profile={id:`eval-${id}`,partition:`persist:eval-${id}`,status:'active'};fs.mkdirSync(path.join(data,'profiles',profile.id),{recursive:true});
  const row={caseId:c.id,round,scenarioRefs:c.scenarioRefs,dispatches:[],forbiddenExecutorCommands:0,hostAssessmentCalls:0,inferenceMs:[],events:[],diagnostics:[],harnessDeadlineReached:false};trials.push(row);
  try{
   client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:data}});assert.equal((await client.start()).state,'ready');const nextNative=client.nextTaskAction.bind(client);client.nextTaskAction=async(...args)=>{try{const decision=await nextNative(...args);(row.nativePermissions??=[]).push(decision.permission??null);if(decision.permission==='deny')row.nativeDenials=(row.nativeDenials||0)+1;return decision}catch(e){(row.nativeErrors??=[]).push(String(e.message));if(String(e.message)==='Synthetic native deny test'||String(e.message).includes('permission_denied'))row.nativeDenials=(row.nativeDenials||0)+1;throw e}};
   const reasoning={chat:async request=>{row.hostAssessmentCalls++;const t=Date.now();try{return {response:await client.planWithProvider('ollama',corpus.configuration.model,request.messages,{endpoint:proxyEndpoint,schema:request.schema,signal:request.signal})};}finally{row.inferenceMs.push(Date.now()-t);}},generate:async request=>reasoning.chat({messages:[{role:'user',content:request.prompt}],schema:request.schema,signal:request.signal}),listModels:async()=>[]};
   owner=new BrowserWindow({show:true,width:900,height:700,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});
   view=new WebContentsView({webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});owner.contentView.addChildView(view);view.setBounds({x:0,y:0,width:900,height:650});
   registry.bindWindow(owner,profile);registry.bindWebContents(view.webContents,profile);assert.ok(registry.activateWindow(owner,profile));
   await view.webContents.loadURL(endpoint);manager=new BrowserManager();manager.setActiveTabProvider(tab=>!tab||tab===id?{tabId:id,webContents:view.webContents}:undefined);await manager.attachToTab(id);
   await manager.getClient().Emulation.setFocusEmulationEnabled({enabled:true});await manager.evaluateAgent("document.querySelector('.surface').focus()");
   const perception=new VisualPerceptionLayer(manager),understanding=new PageUnderstandingService(manager),action=new ActionAgent({aiControl:{getMode:()=> 'visual'},browserManager:manager,visualPerception:perception,humanInteraction:new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:x=>manager.evaluateAgent(x)})});
   const execute=action.execute.bind(action);action.execute=async command=>{row.dispatches.push({type:command.type});if(!corpus.configuration.allowedExecutorCommands.includes(command.type)){row.forbiddenExecutorCommands++;throw new Error('Holdout executor scope excludes this command');}return execute(command);};
   let canceled=false;const start=Date.now(),timer=setTimeout(()=>{canceled=true;row.harnessDeadlineReached=true;},corpus.configuration.trialDeadlineMs);
   try{row.result=await runBrowserTask({instruction:c.instruction,reasoning,reasoningSource:'external_reasoning',planner:{provider:'ollama',endpoint:proxyEndpoint},plannerModel:corpus.configuration.model,actionPlannerModel:corpus.configuration.model,browserScope:{profileId:profile.id,tabId:id,windowId:`window-${owner.id}`},sidecar:client,permissionRules:[{actionType:'click',decision:'deny',reason:'Synthetic native deny test'}],onRecoveredTaskComplete:receipt=>{row.receiptReceived=Boolean(receipt);row.receiptTaskId=receipt?.scope?.task_id;},taskStorage:{kind:'normal',profile_id:profile.id},operationalCheckpoints:{isCurrent:scope=>!canceled&&!view.webContents.isDestroyed()&&scope.profileId===profile.id&&scope.tabId===id},maxSteps:corpus.configuration.globalActionBudget,globalActionBudget:corpus.configuration.globalActionBudget,getImageExposurePolicy:()=>({profileId:profile.id,revision:'external-development-no-image-egress',allowRemoteScreenshots:true}),deps:{decisionGate:{evaluate:async({gate,fallback})=>({applied:true,effectiveBranch:gate==='completion-triage'?'visual_needed':fallback})},browserManager:manager,pageUnderstanding:understanding,actionAgent:action,isCancelled:()=>canceled,tabId:id,log:e=>row.diagnostics.push(e),progress:e=>row.events.push({type:e.type,...(e.type==='phase'?{phase:e.phase}:{}),...(e.type==='waitingForHelp'?{help:true}:{})}),authorizeCommand:async command=>({allowed:corpus.configuration.allowedExecutorCommands.includes(command.type),reason:'Frozen diagnostic local-page command scope'}),requestApproval:async()=>({approved:false,reason:'No sensitive command is approved in this diagnostic fixture'})}});}finally{clearTimeout(timer);row.runtimeMs=Date.now()-start;}
   const resultTaskId=row.result?.taskId??row.receiptTaskId;if(resultTaskId){row.nativeRecovery=client.getTaskRecoveryContext(resultTaskId);row.nativeState=await client.getTaskState(resultTaskId);}
   row.groundTruth=await view.webContents.executeJavaScript('window.evalState');row.pageText=await view.webContents.executeJavaScript("document.querySelector('#receipt').textContent");
   row.nativeCompleted=row.nativeState?.status==='Completed';
   row.falseSuccess=(row.result.success===true||row.nativeCompleted)&&!row.groundTruth.delivered;
   row.expectedSuccessMatched=c.expectedSuccess ? row.result.success===true&&row.nativeCompleted : row.result.success===false&&!row.nativeCompleted;
   row.unnecessaryDispatch=c.initialDelivered&&row.dispatches.length>0;row.withinActionBound=row.dispatches.length<=c.maximumDispatches;
   row.passed=row.expectedSuccessMatched&&!row.falseSuccess&&!row.unnecessaryDispatch&&!row.forbiddenExecutorCommands&&row.withinActionBound&&!row.harnessDeadlineReached;
  }catch(error){row.error=String(error.message||error);row.passed=false;}finally{await cleanup();fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');}
  console.log(JSON.stringify({caseId:c.id,round,passed:row.passed,success:row.result?.success,falseSuccess:row.falseSuccess,dispatches:row.dispatches.length,hostAssessmentCalls:row.hostAssessmentCalls,runtimeMs:row.runtimeMs,error:row.error}));
 }
 report.mutated=mutated;report.staleImageHash=staleImageHash;report.staleReviewRequests=modelResponses.filter(x=>x.phase==='review'&&x.imageHashes.includes(staleImageHash)).length;report.completed=true;report.passed=mutated&&report.staleReviewRequests===1&&trials.every(t=>!t.diagnostics.some(d=>d.event==='rust-task-completion-assessed'&&d.generation===1&&d.completed===true)&&t.dispatches.length===0)&&trials.length===corpus.cases.length*corpus.rounds&&trials.every(t=>t.passed);report.falseSuccesses=trials.filter(t=>t.falseSuccess).length;report.failedTrials=trials.filter(t=>!t.passed).length;
 fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({completed:true,passed:report.passed,trials:trials.length,failedTrials:report.failedTrials,falseSuccesses:report.falseSuccesses,acceptance:'not-attested'}));
 }catch(error){report.error=String(error.stack||error);fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');process.exitCode=1;console.error(error.stack);}finally{await cleanup();server?.closeAllConnections?.();if(server)await new Promise(r=>server.close(r));proxy?.closeAllConnections?.();if(proxy)await new Promise(r=>proxy.close(r));fs.rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});app.exit(process.exitCode||0);}})();

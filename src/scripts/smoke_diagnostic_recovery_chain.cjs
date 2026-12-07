/* Real compiled main chat -> Chromium/input -> SDK/Rust -> diagnostic file.
 * Planner, independent reviews, guidance and consent are controlled fixtures.
 * No remote provider, installed model, user profile or actual network form send. */
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const out=process.env.OYVYO_DIAGNOSTIC_CHAIN_DIR,binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(out&&!fs.existsSync(out));assert.ok(binary&&fs.existsSync(binary));fs.mkdirSync(out,{recursive:true});
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,binary,'src/main/chat.ts','src/core/browser_task_runtime.ts','src/core/rust_sidecar_client.ts','src/core/recovery_context.ts','src/security/agent_diagnostics.ts','crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/protocol.rs','crates/oyvyo-agent-sidecar/src/recovery_diagnostics.rs',...['main/chat','main/tabs','core/browser_task_runtime','core/browser_manager','core/rust_sidecar_client','core/recovery_context','security/agent_diagnostics','agents/action_agent','ai/human_interaction'].map(p=>'dist/'+p+'.js')];
const report={passed:false,actualMainChat:false,actualChromiumInput:false,actualRustAuthority:false,realModelQuality:false,syntheticPlannerReviewer:true,syntheticGuidanceConsent:true,renderedPanelVerified:false,acceptance:'not-attested',physicalCommands:[],actionRequests:0,reviewRequests:0,approvals:0,goalAssessments:0,effectAssessments:0,classifications:0,fixtureErrors:[],frozenSha256:Object.fromEntries(files.map(p=>[p,sha(p)]))};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-diagnostic-chain-'));app.setPath('userData',temp);
const tabs=require('../../dist/main/tabs'),{windowContextRegistry}=require('../../dist/profiles/window_context_registry');
const {BrowserManager}=require('../../dist/core/browser_manager'),{RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {VisualPerceptionLayer}=require('../../dist/ai/visual_perception'),{HumanInteraction}=require('../../dist/ai/human_interaction'),{PageUnderstandingService}=require('../../dist/ai/page_understanding_service'),{ActionAgent}=require('../../dist/agents/action_agent');
const {handleChatInput,registerChatRuntime,abortCurrentChat}=require('../../dist/main/chat'),{settingsCache}=require('../../dist/main/settings');
const {sharedPermissionManager}=require('../../dist/agents/agent_permissions'),{appendSanitizedDiagnostic}=require('../../dist/security/agent_diagnostics');
const longReview=process.env.OYVYO_REVIEW_LONG_GOAL==='1',coverageReview=longReview||process.env.OYVYO_REVIEW_COVERAGE==='1';report.longAuthorizedGoalContext=longReview;report.partialPageCoverage=coverageReview;
const secret='SYNTHETIC_PRIVATE_CHAIN_7381';
const query='consulta pública cobalto-9281',guidance='Continue a submissão atual. ORIENTACAO_SENTINELA_4821',receipt='Public submission receipt verified.',awaiting='Public form awaiting submission.';
const goal=`Preencha a consulta pública \"${query}\", submeta o formulário e confirme o recibo.`+(longReview?' Observe somente o formulário público. '.repeat(51)+' FINAL CONSTRAINT: never export private values. 🦜':'');
const html='<!doctype html><meta charset="utf-8"><title>Public form fixture</title><form method="post" action="/submit"><label>Public query <input id="query" name="publicQuery" aria-label="Public query"></label><button id="submit" type="submit" aria-label="Submit public form">Submit public form</button></form><p id="state">'+awaiting+'</p><input name="apiToken" aria-label="API token" value="'+secret+'"><span>'+secret+'</span><script>document.querySelector("form").onsubmit=e=>{e.preventDefault();window.submissions=(window.submissions||0)+1;document.getElementById("state").textContent='+JSON.stringify(receipt)+';};</script>';
report.goalUtf8Bytes=Buffer.byteLength(goal);report.goalJsonBytes=Buffer.byteLength(JSON.stringify(goal));
const coverageHtml=coverageReview?'<div style=\"height:60px;overflow:auto\"><div style=\"height:600px\">Only a rendered subset of public rows is available.</div></div><iframe sandbox srcdoc=\"<p>Public inaccessible frame</p>\"></iframe>':'';
let owner,view,client,manager,extensions,server,deadline,endpoint,submitId,guidancePromise,guidanceSent=false,applied=false,filled=false,submitted=false;
const traceFile=path.join(out,'session.jsonl'),outgoing=[];
const action=(type,id,value,thought)=>({action_type:type,target_id:id,x:null,y:null,value,thought,effect_dependency:'independent'});
const controls=prompt=>JSON.parse(prompt.split('\nCURRENT CONTROLS (prioritized by overlap with the task):\n')[1].split('\n')[0]);
const target=(text,label)=>{const line=text.split('\n').find(line=>line.includes(label));assert.ok(line,'Current public control required');return Number(line.match(/^\[(\d+)\]/)[1]);};
const pending=()=>({answer:null,status:'pending',completed:false,quote:null,confidence:1,evidence:['page_after'],explanation:'The current public form has not produced its submission receipt.',next_requirement:{kind:'action',missing_delivery:'Verified public submission receipt',next_step:'Continue the authorized current form submission'}});
(async()=>{try{
 await app.whenReady();deadline=setTimeout(()=>{report.deadlineExpired=true;abortCurrentChat();},90000);
 server=http.createServer((req,res)=>{if(req.method==='GET'){res.setHeader('content-type','text/html; charset=utf-8');res.end(html+coverageHtml);return;}
 let body='';req.on('data',chunk=>{body+=chunk;if(body.length>100000)req.destroy();});req.on('end',()=>{try{
  assert.ok(!body.includes(secret));const input=JSON.parse(body),prompt=input.messages.at(-1).content;let response;
  if(process.env.OYVYO_CAPTURE_PLANNER_PROMPTS==='1'){(report.syntheticPublicRequestCount??=0);report.syntheticPublicRequestCount++;const file=path.join(out,'synthetic-public-requests.json');const requests=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];requests.push(input);fs.writeFileSync(file,JSON.stringify(requests,null,2)+'\n');}
  if(prompt.startsWith('ASSISTANCE ELIGIBILITY REVIEW.')){
   report.reviewRequests++;const data=JSON.parse(prompt.split('\nDATA: ')[1]);assert.ok(data.current_evidence.includes(awaiting));
   if(coverageReview){if(longReview)assert.ok(Buffer.byteLength(goal)>2200);assert.equal(data.authorized_goal,goal);assert.equal(data.context_coverage.authorized_goal_partial,false);assert.equal(data.context_coverage.page.status,'provided');for(const limitation of ['inaccessible_frames','possible_virtualization'])assert.ok(data.context_coverage.page.limitations.includes(limitation));report.reviewGoalPreserved=true;report.reviewCoverage=data.context_coverage;}
   response={schema_version:1,task_id:data.task_id,profile_id:data.profile_id,tab_id:data.tab_id,objective_revision:data.objective_revision,generation:data.generation,observation_fingerprint:data.observation_fingerprint,verdict:'investigate',dependency:null,quote:awaiting,question:null,
    next_action:action('wait',null,null,'The current public form remains available for inspection'),explanation:'The current document supports safe investigation without a demonstrated human-only dependency.'};
  }else{
   report.actionRequests++;assert.ok(Buffer.byteLength(prompt)<=7000);const text=controls(prompt);
   if(process.env.OYVYO_CAPTURE_PLANNER_PROMPTS==='1'){const header=text.match(/^received=(\d+); included=(\d+); omitted=(\d+); rows_partial=(true|false); details_bounded=true\n/);assert.ok(header,'Control row coverage must be explicit');const received=Number(header[1]),included=Number(header[2]),omitted=Number(header[3]),partial=header[4]==='true';const rows=text.slice(header[0].length).split('\n').filter(Boolean);assert.equal(rows.length,included);assert.equal(received,included+omitted);assert.equal(partial,included<received);for(const row of rows){assert.match(row,/^\[\d+\] /);if(row.includes('secret_value_redacted=true')&&row.includes('value='))assert.ok(row.includes('value=\"[redacted]\"'));}(report.controlProjectionCoverage??=[]).push({received,included,omitted,partial,promptBytes:Buffer.byteLength(prompt)});}
   if(report.actionRequests===1)response=action('type',target(text,'Public query'),query,'The requested public query becomes visible in the editable field');
   else if(report.actionRequests===2){assert.ok(filled&&!submitted);response=action('request_help',null,'Which public form control should be used next?','A public form step still needs to be completed');}
   else if(report.actionRequests===3){assert.ok(applied&&filled&&!submitted);submitId=target(text,'Submit public form');response=action('click',submitId,null,'The public submission receipt becomes visible');}
   else throw new Error('Unexpected extra action planning');
  }
  res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify(response)},done:true}));
 }catch(error){report.fixtureErrors.push({phase:'provider',name:error.name,message:error.message});res.statusCode=500;res.end('controlled fixture assertion failed');abortCurrentChat();}});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));endpoint=`http://127.0.0.1:${server.address().port}`;
 const profile={id:'diagnostic-chain-profile',partition:'persist:profile-diagnostic-chain-profile',status:'active'},tabId='diagnostic-chain-tab';
 owner=new BrowserWindow({show:false,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});const windowId=`window-${owner.id}`;
 windowContextRegistry.bindWindow(owner,profile);assert.ok(windowContextRegistry.activateWindow(owner,profile));
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===windowId?owner:null,getBrowserSession:p=>session.fromPartition(p),getBrowserManager:()=>manager,isBusy:()=>Boolean(extensions?.isBusy)});
 assert.ok(tabs.setCanvasBounds({x:0,y:124,width:800,height:444},windowId));tabs.createTab(endpoint,profile,{id:tabId,targetWindowId:windowId,activation:'foreground'});tabs.switchToTab(tabId);view=tabs.getBrowserTabs().get(tabId).view;await view.webContents.loadURL(endpoint);
 manager=new BrowserManager();manager.setActiveTabProvider(id=>!id||id===tabId?{tabId,webContents:view.webContents}:undefined);await manager.attachToTab(tabId);
 manager.captureScreenshot=async()=>{throw new Error('No visual assessment in this fixture');};
 client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:temp,OYVYO_MODELS_DIR:path.join(temp,'uninstalled-models')}});await client.start();assert.ok(client.status.capabilities.includes('agent.recovery-diagnostics.v1'));
 if(process.env.OYVYO_CAPTURE_PLANNER_PROMPTS==='1'){const observe=client.observeTask.bind(client);client.observeTask=async(id,value)=>{const data=JSON.stringify(value);assert.ok(!data.includes(secret));const file=path.join(out,'synthetic-public-observations.json');const entries=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];entries.push(value);fs.writeFileSync(file,JSON.stringify(entries,null,2)+'\n');return observe(id,value);};}
 const perception=new VisualPerceptionLayer(manager),human=new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:expression=>manager.evaluateAgent(expression)});
 let mode='AI';const agent=new ActionAgent({aiControl:{getMode:()=>mode,setMode:value=>{mode=value;}},humanInteraction:human,browserManager:manager,visualPerception:perception});
 const execute=agent.execute.bind(agent);agent.execute=async command=>{assert.ok(['replaceText','clickId'].includes(command.type));report.physicalCommands.push(command.type);const initialScope=manager.getAgentScopeRevision();try{await execute(command);}catch(error){(report.syntheticExecutionErrors??=[]).push({commandType:command.type,name:error.name,message:String(error.message).slice(0,1024),initialScope,currentScope:manager.getAgentScopeRevision(),markScope:perception.markScopeRevision,markScopeKnown:perception.markScopeKnown,queryFocused:await view.webContents.executeJavaScript('document.activeElement===document.getElementById("query")')});throw error;}
  if(command.type==='replaceText'){filled=await view.webContents.executeJavaScript('document.getElementById("query").value')===query;assert.ok(filled);}
  if(command.type==='clickId'){submitted=await view.webContents.executeJavaScript('window.submissions||0')===1;assert.ok(submitted);}};
 const reasoning={pinActiveTask:()=>Symbol('fixture-lease'),unpinActiveTask:()=>{},ensureReady:async()=>true,setChatOpen:()=>{},listModels:async()=>[],generate:async()=>{throw new Error('Unexpected extra planner');},chat:async({messages})=>{try{
  const prompt=messages.map(m=>String(m.content)).join('\n');assert.ok(!prompt.includes(secret));
  if(prompt.includes("Classify whether the user's latest message")){report.classifications++;return{response:JSON.stringify({objective_changed:false,objective:null,confidence:1})};}
  if(prompt.includes('TASK COMPLETION ASSESSMENT')){assert.ok(prompt.includes('Set next_requirement=null for complete.'));assert.ok(prompt.includes('read={reference,start_utf16,max_utf16}'));report.goalAssessments++;const page=JSON.parse(prompt.match(/CURRENT PAGE \(reference page_after\): (.*)/)[1]);
   const complete=page.text.includes(receipt);assert.equal(complete,submitted);return{response:JSON.stringify(complete?{answer:{schema_version:1,text:'The requested public form was submitted and its receipt is visible.'},status:'complete',completed:true,quote:receipt,confidence:1,evidence:['page_after'],explanation:'The current document contains the public submission receipt.',next_requirement:null}:pending())};}
  assert.ok(!prompt.includes('Set next_requirement='));assert.ok(!prompt.includes('read={reference,start_utf16,max_utf16}'));assert.ok(prompt.includes('Return only effect, impact, evidence and uncertainty'));report.effectAssessments++;const after=JSON.parse(prompt.match(/AFTER PAGE \(reference after_page\): (.*)/)[1]);assert.ok(after.fields.some(value=>value.includes(query))||after.text.includes(receipt));
  return{response:JSON.stringify({effect:'confirmed',impact:'nonblocking',evidence:['before_page','after_page'],uncertainty:null})};
 }catch(error){report.fixtureErrors.push({phase:'assessor',name:error.name,message:error.message});throw error;}}};
 extensions={isBusy:false,embeddedModels:reasoning,browserManager:manager,pageUnderstanding:new PageUnderstandingService(manager),actionAgent:agent,decisionGate:{evaluate:async()=>({applied:true,effectiveBranch:'structured_sufficient'})}};
 const send=owner.webContents.send.bind(owner.webContents);owner.webContents.send=(channel,payload)=>{if(channel==='agent-status')outgoing.push(structuredClone(payload));send(channel,payload);};
 sharedPermissionManager.setRequestHandler(request=>{report.approvals++;assert.equal(request.currentUrl,endpoint+'/');assert.equal(request.command.type,'clickId');assert.equal(request.command.data.id,submitId);sharedPermissionManager.resolve(request.id,true);});
 settingsCache.provider='ollama';settingsCache.ollamaUrl=endpoint;settingsCache.models.controller='synthetic-chain';settingsCache.models.action='synthetic-chain';
 registerChatRuntime({getExtensions:()=>extensions,getSidecar:()=>client,appendSessionLog:row=>{
  appendSanitizedDiagnostic(traceFile,row);
  if(row.event==='rust-recovery-decision'&&row.decision==='investigate'&&!guidanceSent){guidanceSent=true;guidancePromise=handleChatInput(guidance,tabId);}
  if(row.event==='agent-guidance-applied')applied=true;
 }});
 const result=await handleChatInput(goal,tabId);report.chatResult=result;report.guidanceResult=await guidancePromise;
 assert.equal(result.success,true);assert.ok(report.guidanceResult.success&&report.guidanceResult.queued);assert.deepEqual(report.fixtureErrors,[]);
 assert.deepEqual(report.physicalCommands,['replaceText','clickId']);assert.equal(report.actionRequests,3);assert.equal(report.reviewRequests,1);assert.equal(report.approvals,1);assert.equal(report.classifications,1);assert.ok(applied&&filled&&submitted);
 assert.equal(await view.webContents.executeJavaScript('window.submissions'),1);assert.equal(extensions.isBusy,false);assert.ok(outgoing.some(row=>row.progress?.type==='complete'&&row.progress.success===true));assert.equal(outgoing.at(-1).busy,false);
 const raw=fs.readFileSync(traceFile,'utf8'),rows=raw.trim().split('\n').map(line=>JSON.parse(line));
 for(const marker of [secret,query,'cobalto-9281',guidance,'ORIENTACAO_SENTINELA_4821',receipt,endpoint])assert.ok(!raw.includes(marker));
 const find=(event,predicate=()=>true)=>{const row=rows.find(row=>row.event===event&&predicate(row));assert.ok(row,'Expected trace event '+event);return row;};
 const fill=find('command-executed',row=>row.commandType==='replaceText'),proposed=find('rust-recovery-decision',row=>row.decision==='proposed'),investigate=find('rust-recovery-decision',row=>row.decision==='investigate'),discard=find('stale-action-discarded',row=>row.reason==='guidance_changed'),guidanceApplied=find('agent-guidance-applied'),submit=find('command-executed',row=>row.commandType==='clickId'),effect=rows.findLast(row=>row.event==='rust-effect-assessed'),complete=rows.findLast(row=>row.event==='rust-task-completion-assessed'&&row.completed);
 const chain=[fill,proposed,investigate,discard,guidanceApplied,submit,effect,complete];assert.ok(effect&&complete);assert.ok(chain.every(row=>row.taskId===fill.taskId&&row.objectiveRevision===1));assert.ok(chain.every((row,i)=>i===0||chain[i-1].eventSequence<row.eventSequence));
 const escalation=find('rust-recovery-decision',row=>row.decision==='escalate');assert.equal(escalation.reason,'external_planning_requested');
 const selectedFill=find('rust-action-selected',row=>row.actionId===fill.actionId),selectedSubmit=find('rust-action-selected',row=>row.actionId===submit.actionId);
 const fillEffect=find('rust-effect-assessed',row=>row.actionId===fill.actionId);
 assert.match(selectedFill.expectationId,/^[a-f0-9]{32}$/);assert.equal(selectedFill.expectationId,fillEffect.expectationId);assert.equal(selectedSubmit.expectationId,effect.expectationId);
 assert.equal(selectedFill.evidenceId,fillEffect.beforeEvidenceId);assert.equal(selectedSubmit.evidenceId,effect.beforeEvidenceId);assert.equal(complete.evidenceId,effect.afterEvidenceId);
 for(const evaluation of [fillEffect,effect]){assert.ok(rows.some(row=>row.event==='agent-evidence-accepted'&&row.evidenceId===evaluation.beforeEvidenceId&&row.generation===evaluation.beforeGeneration));assert.ok(rows.some(row=>row.event==='agent-evidence-accepted'&&row.evidenceId===evaluation.afterEvidenceId&&row.generation===evaluation.afterGeneration));}
 assert.ok(!outgoing.some(row=>row.progress?.type==='waitingForHelp'));
 assert.equal(guidanceApplied.decision,'retain_objective');assert.equal(submit.actionId,effect.actionId);assert.equal(submit.generation,effect.beforeGeneration);assert.equal(effect.effect,'confirmed');assert.equal(complete.status,'complete');
 const task=rows.filter(row=>row.taskId===fill.taskId&&Number.isSafeInteger(row.eventSequence));assert.deepEqual(task.map(row=>row.eventSequence),task.map((_,i)=>i+1));
 report.actualMainChat=true;report.actualChromiumInput=true;report.actualRustAuthority=true;report.orderedChain=chain;report.logRows=rows.length;report.noRawContent=true;report.singleSubmission=true;report.passed=true;
 }catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 clearTimeout(deadline);sharedPermissionManager.setRequestHandler(undefined);registerChatRuntime({getExtensions:()=>null,appendSessionLog:()=>{}});await manager?.disconnect().catch(()=>{});await client?.stop(1500).catch(()=>{});
 for(const tab of tabs.getBrowserTabs().values())if(!tab.view.webContents.isDestroyed())tab.view.webContents.close({waitForBeforeUnload:false});tabs.resetBrowserTabsForTests();tabs.registerTabsRuntime({getMainWindow:()=>null,isBusy:()=>false});if(owner&&!owner.isDestroyed())owner.destroy();server?.closeAllConnections?.();if(server?.listening)await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});report.closedAndCleaned=true;
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,error:report.error,commands:report.physicalCommands,fixtureErrors:report.fixtureErrors}));app.exit(report.passed?0:1);
 }})();

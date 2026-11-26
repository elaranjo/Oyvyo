/* Actual Electron/host/SDK/Rust/loopback transport; synthetic assessor/planner.
 * Public fields only except a synthetic protected echo used to check redaction.
 * Stops after planning, before action. No quality/chat/UI/distribution claim. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto');
const {app,BrowserWindow}=require('electron');
const {VisualPerceptionLayer}=require('../../dist/ai/visual_perception');
const {BrowserManager}=require('../../dist/core/browser_manager'),{runBrowserTask}=require('../../dist/core/browser_task_runtime'),{RustSidecarClient}=require('../../dist/core/rust_sidecar_client'),{windowContextRegistry}=require('../../dist/profiles/window_context_registry');
const out=process.env.OYVYO_FIELD_REPORT_DIR,binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(out&&!fs.existsSync(out));assert.ok(binary&&fs.existsSync(binary));fs.mkdirSync(out,{recursive:true});
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const inputs=[__filename,binary,'src/core/browser_task_runtime.ts','src/core/verification_evidence.ts','src/core/context_excerpt.ts','crates/oyvyo-agent-sidecar/src/main.rs','dist/core/browser_task_runtime.js','dist/core/verification_evidence.js','dist/core/context_excerpt.js','dist/core/rust_sidecar_client.js'];
const report={passed:false,actualElectron:false,actualHostSdkRust:false,syntheticPlanner:true,syntheticAssessor:true,fullMainChatUi:false,realModelQuality:false,actionCalls:0,screenshotCalls:0,providerCalls:0,acceptance:'not-attested',frozenSha256:Object.fromEntries(inputs.map(p=>[p,sha(p)]))};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-field-projection-'));app.setPath('userData',temp);
const lateField=process.env.OYVYO_LATE_FIELD_CONTEXT==='1';report.lateFieldContext=lateField;
const secret='SYNTHETIC_PRIVATE_Cobalto_5871',fact='Cobalto quota: 37 café 🦜.',goal='Inspect the Cobalto quota public value.';
const html='<!doctype html><meta charset="utf-8"><title>Public fields</title>'+Array.from({length:28},(_,i)=>`<input name="unrelated-${i}" value="Unrelated public value">`).join('')+`<input name="apiToken" value="${secret}"><textarea name="Cobalto quota">${'Unrelated public context. '.repeat(lateField?1800:20)}\n${fact}</textarea>`;
let win,manager,client,cancelled=false,packet,assessment=false;const failures=[];const deadline=setTimeout(()=>{cancelled=true;report.deadlineExpired=true;},60000);
const server=http.createServer((req,res)=>{if(req.method==='GET'){res.setHeader('content-type','text/html; charset=utf-8');res.end(html);return;}
 let body='';req.on('data',chunk=>{body+=chunk;if(body.length>100000)req.destroy();});req.on('end',()=>{try{
  report.providerCalls++;const input=JSON.parse(body),prompt=input.messages.at(-1).content;
  assert.ok(!body.includes(secret));assert.ok(Buffer.byteLength(prompt)<=7000);
  const section=prompt.split('\nFIELDS:\n')[1].split('\n')[0];const fields=JSON.parse(section);
  assert.ok(fields.includes(fact),fields);assert.ok(fields.includes('partial=true'),fields);assert.ok(fields.includes('received=20'),fields);
  report.plannerFields=fields;(report.providerPromptSuffixes??=[]).push(prompt.slice(-1600));
  res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify({action_type:'wait',target_id:null,x:null,y:null,value:null,thought:'The public quota remains observable',effect_dependency:'independent'})},done:true}));
 }catch(error){failures.push(error.message);res.statusCode=500;res.end('fixture assertion failed');}});});
(async()=>{try{
 await app.whenReady();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 win=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false,partition:'private-field-projection'}});
 const profile={id:'fields-profile',partition:'private-field-projection',status:'active',name:'Synthetic',isDefault:false};windowContextRegistry.bindWindow(win,profile);assert.ok(windowContextRegistry.activateWindow(win,profile));
 await win.loadURL(`http://127.0.0.1:${server.address().port}/`);report.actualElectron=true;
 if(lateField){const text=await win.webContents.executeJavaScript('document.querySelector(\"textarea\").value');report.factOffsetUTF16=text.indexOf(fact);report.sourceValueUTF16=text.length;assert.ok(report.factOffsetUTF16>16000);}
 manager=new BrowserManager({maxConnectAttempts:1});const scope={profileId:profile.id,tabId:'fields-tab'};assert.ok(await manager.attachToWebContents(win.webContents,scope.tabId));
 manager.captureScreenshot=async()=>{report.screenshotCalls++;throw new Error('Unexpected capture');};
 client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:path.join(temp,'sidecar'),OYVYO_MODELS_DIR:path.join(temp,'uninstalled-models')}});await client.start();
 const observe=client.observeTask.bind(client);client.observeTask=async(id,value)=>{report.observeFieldCount=value.fields.length;assert.equal(value.fields.length,20);assert.equal(value.content.omitted_fields,10);assert.ok(value.fields[0].value.includes(fact));assert.equal(value.fields[0].projection.valuePartial,true);assert.ok(!JSON.stringify(value).includes(secret));packet=value;return observe(id,value);};
 const next=client.nextTaskAction.bind(client);client.nextTaskAction=async(...args)=>{const result=await next(...args);assert.equal(result.kind,'action');assert.equal(result.action.actionType,'wait');cancelled=true;return result;};
 let mode='USER';const result=await runBrowserTask({instruction:goal,browserScope:scope,sidecar:client,planner:{provider:'ollama',endpoint:`http://127.0.0.1:${server.address().port}`},plannerModel:'synthetic-fields',
 reasoning:{provider:'embedded',listModels:async()=>[],generate:async()=>{throw new Error('Unexpected text planning');},chat:async request=>{const prompt=request.messages.map(message=>String(message.content)).join('\n');assert.ok(prompt.includes('TASK COMPLETION ASSESSMENT'));const page=JSON.parse(prompt.match(/CURRENT PAGE \(reference page_after\): (.*)/)[1]);assert.ok(page.fields[0].includes(fact));assert.ok(!prompt.includes(secret));assessment=true;return{response:JSON.stringify({answer:null,status:'pending',completed:false,quote:null,confidence:1,evidence:['page_after'],explanation:'Controlled fixture still requires planning before stopping.',next_requirement:{kind:'action',missing_delivery:'Controlled planning stage',next_step:'Inspect the current quota'}})};}},
 deps:{browserManager:manager,aiControl:{getMode:()=>mode,setMode:value=>{mode=value;}},actionAgent:{visualPerception:new VisualPerceptionLayer(manager),execute:async()=>{report.actionCalls++;throw new Error('No action expected');}},log:()=>{},isCancelled:()=>cancelled}});
 report.runtimeResult=result;report.assessmentReached=assessment;report.packetCaptured=Boolean(packet);assert.ok(!JSON.stringify(result).includes(secret));assert.equal(result.success,false);assert.ok(cancelled&&assessment&&packet,JSON.stringify(result));assert.equal(report.providerCalls,1);assert.deepEqual(failures,[]);assert.equal(report.actionCalls,0);assert.equal(report.screenshotCalls,0);
 report.actualHostSdkRust=true;report.sourceFields=30;report.hostIncluded=20;report.verifierIncluded=12;report.controlledStopBeforeAction=true;report.passed=true;
 }catch(error){report.error=error.stack;process.exitCode=1;}finally{
 clearTimeout(deadline);await client?.stop(1500);await manager?.disconnect().catch(()=>{});if(win&&!win.isDestroyed())win.destroy();if(server.listening)await new Promise(r=>server.close(r));fs.rmSync(temp,{recursive:true,force:true});report.temporaryDataRemoved=true;report.closedNativeSurfaces=true;fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,error:report.error,providerCalls:report.providerCalls}));app.exit(report.passed?0:1);
 }})();

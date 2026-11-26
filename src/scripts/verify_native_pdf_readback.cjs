/* SDK/Rust + real filesystem readback proof. Existing public Electron PDF bytes
 * are a frozen fixture. Planner, assessor, page/view and consent are fixtures;
 * no native picker, Electron process, chat or agent export executor is claimed. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),http=require('node:http'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {writeVerifiedNativeFile,readVerifiedNativeFile}=require('../../dist/tools/native_file_delivery');
const {NativeToolReadbackStore}=require('../../dist/tools/native_tool_readback');
const {browserToolCommandDigest}=require('../../dist/tools/browser_task_contracts');
const {nativeToolObservationDigest}=require('../../dist/tools/native_tool_observation');
const binary=path.resolve(process.env.OYVYO_SIDECAR_PATH||'target/release/oyvyo-agent');
const fixture=path.resolve('docs/evidence/complete-agent-architecture/native-pdf-source-scope/native-1/delivered.pdf');
assert.ok(process.env.OYVYO_PDF_READBACK_REPORT_DIR);const out=path.resolve(process.env.OYVYO_PDF_READBACK_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[binary,fixture,__filename,'src/tools/native_file_delivery.ts','src/tools/native_tool_readback.ts','src/tools/native_tool_observation.ts','src/core/rust_sidecar_client.ts','src/core/verification_evidence.ts','crates/oyvyo-core/src/native_tool_observation.rs','crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/protocol.rs','dist/tools/native_file_delivery.js','dist/tools/native_tool_readback.js','dist/tools/native_tool_observation.js','dist/core/rust_sidecar_client.js','dist/core/verification_evidence.js'];
const report={schemaVersion:1,passed:false,actualRustSdk:true,actualFilesystem:true,pdfBytesFromHistoricalElectronFixture:true,nativePicker:false,actualElectron:false,agentExecutor:false,plannerFixture:true,assessorFixture:true,pageAndDocumentFixture:true,consentFixture:true,acceptance:'not-attested',frozenSha256:Object.fromEntries(files.map(p=>[path.relative(process.cwd(),p),sha(p)])),cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-pdf-readback-')),command={tool:'save_pdf',landscape:false,print_background:true};let calls=0;
const server=http.createServer((req,res)=>{let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{try{const body=JSON.parse(raw);assert.ok(body.messages.at(-1).content.includes('HOST NATIVE TOOL CAPABILITIES'));calls++;res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify({action_type:'native_tool',target_id:null,x:null,y:null,value:JSON.stringify(command),thought:'Export the requested public PDF and observe the file',effect_dependency:'independent'})},done:true}));}catch{res.statusCode=500;res.end('Invalid fixture request');}});});
const client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:root}});
(async()=>{try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('agent.native-pdf-observation.v1'));
 const planner={provider:'ollama',endpoint:`http://127.0.0.1:${server.address().port}`,model:'pdf-wire-fixture'};
 for(const variant of ['delivered','corrupted','deleted','document-changed','cancelled']){
  const id=`pdf-${variant}`,profileId='pdf-profile',tabId='pdf-tab',url='https://example.test/public';
  await client.startTask(id,'Save the current public page as PDF',false,profileId,tabId,'direct_local_action',40,[],undefined,'pdf-window');
  const page={profileId,tabId,generation:1,url,title:'Public receipt',pageText:'Public export amount: 37 units.',fields:[],nodes:[]};
  const before=await client.observeTask(id,page),scope={task_id:id,profile_id:profileId,tab_id:tabId,window_id:'pdf-window',objective_revision:1,generation:1,observation_fingerprint:before.observationFingerprint};
  const context={scope,available_tools:['save_pdf'],scoped_tabs:[tabId]},decision=await client.nextTaskAction(id,{profileId,tabId},planner,5000,undefined,undefined,context);
  assert.equal(decision.kind,'action');assert.equal(decision.permission,'ask');assert.deepEqual(JSON.parse(decision.action.value),command);
  await assert.rejects(client.beginNativeToolAction(context,decision.action));
  await client.resolveTaskActionPermission(id,1,decision.action.actionId,true);
  await client.beginNativeToolAction(context,decision.action);await assert.rejects(client.beginNativeToolAction(context,decision.action));
  const contents=Object.assign(new EventEmitter(),{getURL:()=>url,isDestroyed:()=>false}),document={documentId:'public-document',documentGraph:'c'.repeat(64),mutationEpoch:0};
  const store=new NativeToolReadbackStore({contents:()=>contents,isLive:()=>true,defaultZoom:()=>1});const digest=browserToolCommandDigest(command);
  store.record(contents,scope,decision.action.actionId,digest,'save_pdf',document);
  const destination=path.join(root,`${variant}.pdf`),receipt=await writeVerifiedNativeFile(destination,fs.readFileSync(fixture),()=>true);assert.equal(receipt.status,'delivered');
  assert.ok(store.setPdfReader(contents,decision.action.actionId,digest,signal=>readVerifiedNativeFile(destination,receipt,()=>!signal?.aborted)));
  await client.recordTaskActionResult(id,1,decision.action,'Harness copied real public PDF bytes; no agent export executor',url,true,'succeeded');
  if(variant==='corrupted'){const bytes=fs.readFileSync(destination);bytes[10]^=1;fs.writeFileSync(destination,bytes);}
  if(variant==='deleted')fs.unlinkSync(destination);
  const controller=new AbortController();if(variant==='cancelled')controller.abort();
  const packet=await store.observe({before:scope,actionId:decision.action.actionId,commandSha256:digest,readDocument:async()=>({...document,...(variant==='document-changed'?{documentId:'replacement-document'}:{})}),signal:controller.signal});
  assert.equal(packet.state.kind,variant==='delivered'?'pdf_file':'unavailable');assert.ok(!JSON.stringify(packet).includes(root));
  const observed=await client.observeTask(id,{...page,generation:2,nativeTool:packet});assert.equal(observed.nativeToolFingerprint,nativeToolObservationDigest(packet));
  const effect={taskId:id,objectiveRevision:1,actionId:decision.action.actionId,beforeGeneration:1,afterGeneration:2,effect:'confirmed',impact:'nonblocking',assessor:'local_reasoning',evidence:[{generation:1,source:'page_observation',fingerprint:before.observationFingerprint},{generation:2,source:'page_observation',fingerprint:observed.observationFingerprint},{generation:2,source:'native_tool_observation',fingerprint:observed.nativeToolFingerprint}]};
  if(variant==='delivered')await client.assessTaskEffect(effect);
  else{await assert.rejects(client.assessTaskEffect(effect));await client.assessTaskEffect({...effect,effect:'uncertain',impact:'uncertain',uncertainty:'Fresh file or document evidence unavailable.'});}
  report.cases.push({variant,passed:true,freshFileState:packet.state.kind,confirmedEffectAccepted:variant==='delivered',dispatchSingleUse:true,consentRequired:true,privatePathAbsent:true});
  await client.cancelTask(id);
 }
 report.plannerCalls=calls;report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{await client.stop(1500);await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});report.cleaned=true;fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error}));}})();

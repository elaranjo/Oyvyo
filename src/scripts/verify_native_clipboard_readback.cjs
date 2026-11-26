/* Actual SDK/Rust authority; clipboard, page, consent, planner and assessor fixtures.
 * No OS clipboard mutation and no proof of model quality or rendered UI. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),http=require('node:http'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {copyVerifiedNativeUrl,readVerifiedNativeClipboard}=require('../../dist/tools/native_clipboard_delivery');
const {NativeToolReadbackStore}=require('../../dist/tools/native_tool_readback');
const {browserToolCommandDigest}=require('../../dist/tools/browser_task_contracts');
const {nativeToolObservationDigest}=require('../../dist/tools/native_tool_observation');
const binary=path.resolve(process.env.OYVYO_SIDECAR_PATH||'target/release/oyvyo-agent');assert.ok(process.env.OYVYO_CLIPBOARD_READBACK_REPORT_DIR);
const out=path.resolve(process.env.OYVYO_CLIPBOARD_READBACK_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[binary,__filename,'src/tools/native_clipboard_delivery.ts','src/tools/native_tool_readback.ts','src/tools/native_tool_observation.ts','src/core/rust_sidecar_client.ts','src/security/agent_context_privacy.ts','crates/oyvyo-core/src/native_tool_observation.rs','crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/protocol.rs','dist/tools/native_clipboard_delivery.js','dist/tools/native_tool_readback.js','dist/tools/native_tool_observation.js','dist/core/rust_sidecar_client.js','dist/security/agent_context_privacy.js'];
const report={schemaVersion:1,passed:false,actualRustSdk:true,actualOsClipboard:false,clipboardFixture:true,pageAndDocumentFixture:true,consentFixture:true,plannerFixture:true,assessorFixture:true,agentExecutor:false,acceptance:'not-attested',frozenSha256:Object.fromEntries(files.map(p=>[path.relative(process.cwd(),p),sha(p)])),cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-clipboard-readback-'));let calls=0;
const command={tool:'copy_url'},url='https://example.test/public';
const server=http.createServer((req,res)=>{let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{try{assert.ok(JSON.parse(raw).messages.at(-1).content.includes('HOST NATIVE TOOL CAPABILITIES'));calls++;res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify({action_type:'native_tool',target_id:null,x:null,y:null,value:JSON.stringify(command),thought:'Copy current public URL and independently verify clipboard equality',effect_dependency:'independent'})},done:true}));}catch{res.statusCode=500;res.end('Invalid fixture');}});});
const client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:root}});
(async()=>{try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('agent.native-clipboard-observation.v1'));
 const planner={provider:'ollama',endpoint:`http://127.0.0.1:${server.address().port}`,model:'clipboard-wire-fixture'};
 for(const variant of ['matching','replaced','source-retired','changed-document','wrong-action','wrong-tool']){
  const id=`clipboard-${variant}`,profileId='clipboard-profile',tabId='clipboard-tab';
  await client.startTask(id,'Copy the public URL of the current page',false,profileId,tabId,'direct_local_action',40,[],undefined,'clipboard-window');
  const page={profileId,tabId,generation:1,url,title:'Public page',pageText:'Public receipt',fields:[],nodes:[]},before=await client.observeTask(id,page);
  const scope={task_id:id,profile_id:profileId,tab_id:tabId,window_id:'clipboard-window',objective_revision:1,generation:1,observation_fingerprint:before.observationFingerprint},context={scope,available_tools:['copy_url'],scoped_tabs:[tabId]};
  const decision=await client.nextTaskAction(id,{profileId,tabId},planner,5000,undefined,undefined,context);assert.equal(decision.kind,'action');assert.equal(decision.permission,'ask');assert.deepEqual(JSON.parse(decision.action.value),command);
  await assert.rejects(client.beginNativeToolAction(context,decision.action));await client.resolveTaskActionPermission(id,1,decision.action.actionId,true);await client.beginNativeToolAction(context,decision.action);await assert.rejects(client.beginNativeToolAction(context,decision.action));
  const contents=Object.assign(new EventEmitter(),{getURL:()=>url,isDestroyed:()=>false}),document={documentId:'clipboard-document',documentGraph:'c'.repeat(64),mutationEpoch:0},digest=browserToolCommandDigest(command),task=new AbortController();
  let clipboardValue='PRIVATE ORIGINAL',live=true;const clipboard={writeText:async text=>{clipboardValue=text;},readText:async()=>clipboardValue};
  const receipt=await copyVerifiedNativeUrl(url,clipboard,()=>live);assert.deepEqual(receipt,{status:'copied'});assert.equal(await readVerifiedNativeClipboard({...receipt},()=>true),undefined);
  const store=new NativeToolReadbackStore({contents:()=>contents,isLive:()=>true,defaultZoom:()=>1});store.record(contents,scope,decision.action.actionId,digest,'copy_url',document);
  assert.ok(store.setClipboardReader(contents,decision.action.actionId,digest,signal=>readVerifiedNativeClipboard(receipt,()=>live&&!signal?.aborted&&!task.signal.aborted),task.signal));
  await client.recordTaskActionResult(id,1,decision.action,'Fixture clipboard write dispatched; separate fresh equality readback required',url,false,'dispatched');
  if(variant==='replaced')clipboardValue='DIFFERENT PRIVATE CONTENT';if(variant==='source-retired')live=false;
  const packet=await store.observe({before:scope,actionId:decision.action.actionId,commandSha256:digest,readDocument:async()=>({...document,mutationEpoch:variant==='changed-document'?1:0})});
  const unavailable=['source-retired','changed-document'].includes(variant);assert.equal(packet.state.kind,unavailable?'unavailable':'clipboard_url');if(!unavailable)assert.equal(packet.state.matches,variant!=='replaced');
  let foreignRejected=false;
  if(['wrong-action','wrong-tool'].includes(variant)){const wrong=structuredClone(packet);if(variant==='wrong-action')wrong.action_id='foreign';else wrong.state={kind:'zoom',factor:1,default_factor:1};await assert.rejects(client.observeTask(id,{...page,generation:2,nativeTool:wrong}));foreignRejected=true;}
  const observed=await client.observeTask(id,{...page,generation:2,nativeTool:packet});assert.equal(observed.nativeToolFingerprint,nativeToolObservationDigest(packet));
  const effect={taskId:id,objectiveRevision:1,actionId:decision.action.actionId,beforeGeneration:1,afterGeneration:2,effect:'confirmed',impact:'nonblocking',assessor:'local_reasoning',evidence:[{generation:1,source:'page_observation',fingerprint:before.observationFingerprint},{generation:2,source:'page_observation',fingerprint:observed.observationFingerprint},{generation:2,source:'native_tool_observation',fingerprint:observed.nativeToolFingerprint}]};
  const positive=!unavailable&&variant!=='replaced';
  if(positive)await client.assessTaskEffect(effect);else{await assert.rejects(client.assessTaskEffect(effect));await client.assessTaskEffect({...effect,effect:'uncertain',impact:'uncertain',uncertainty:'Clipboard equality not confirmed.'});}
  task.abort();assert.equal((await store.observe({before:scope,actionId:decision.action.actionId,commandSha256:digest,readDocument:async()=>({...document})})).state.kind,'unavailable');
  assert.ok(!JSON.stringify(packet).includes(url)&&!JSON.stringify(packet).includes('PRIVATE'));
  report.cases.push({variant,passed:true,state:packet.state.kind,matching:packet.state.matches??null,confirmedEffectAccepted:positive,foreignRejected,receiptCloneRejected:true,readerReleased:true,dispatchSingleUse:true,consentRequired:true,clipboardContentAbsent:true});await client.cancelTask(id);
 }
 report.plannerCalls=calls;report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{await client.stop(1500);await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});report.cleaned=true;fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error}));}})();

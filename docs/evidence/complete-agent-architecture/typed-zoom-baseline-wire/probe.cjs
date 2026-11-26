const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict'),crypto=require('crypto');
const out=__dirname,meta=JSON.parse(fs.readFileSync(path.join(out,'candidate.json'))),root=meta.temporaryRoot;
const {RustSidecarClient}=require(path.join(root,'sdk/core/rust_sidecar_client.js'));
const binary=path.join(root,'target/debug/oyvyo-agent');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const action={action_type:'native_tool',target_id:null,x:null,y:null,value:JSON.stringify({tool:'zoom_set',factor:2}),thought:'Set the browser zoom to two',effect_dependency:'independent'};
const proposal={schema_version:1,subject:{kind:'native_resource',resource_id:'zoom'},predicate:{kind:'native_state',state:{kind:'zoom_equals',factor:2}}};
const requests=[];let client,owned;
const server=http.createServer((req,res)=>{let b='';req.on('data',x=>b+=x);req.on('end',()=>{requests.push({path:req.url,body:JSON.parse(b)});res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({message:{content:JSON.stringify({action,expectation:proposal})}}));});});
const listen=()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const close=()=>new Promise(resolve=>server.close(resolve));
function observation(generation,text){
 const doc='a'.repeat(32),units=text.length;
 return {profileId:'profile',tabId:'tab',generation,url:'https://example.test/page',title:'Public',
  pageText:text,fields:[],nodes:[{targetId:7,nodeId:'agent-element-v1:'+doc+':'+'b'.repeat(32),role:'button',name:'Show result',description:null,value:null,isActionable:true,boundingBox:{x:1,y:1,width:50,height:20,centerX:26,centerY:11}}],
  content:{schema_version:1,source_utf16_units:units,observed_utf16_units:units,selected_utf16_units:units,selection:'prefix',document_sha256:'c'.repeat(64),query_sha256:'d'.repeat(64),limitations:[],omitted_fields:0,
   native_zoom_baseline:{factor:generation===1?1:1.25,default_factor:1},window:{schema_version:1,document_id:doc,document_graph_sha256:'e'.repeat(64),capture_epoch:generation,status:'consistent',reason:null,attempts:1,target_count:1}}};
}
(async()=>{
 const report={scope:'isolated candidate gate enabled; real SDK/JSONL/Rust, fixture planner and observations; no browser actions',binarySha256:sha(binary),sourceGateEnabled:false,actionsPhysicallyDispatched:0};
 try{
  await listen();
  client=new RustSidecarClient({executablePath:binary,spawnProcess:(exe,args,options)=>{owned=require('child_process').spawn(exe,args,options);return owned;}});
  const status=await client.start();assert(status.capabilities.includes('agent.typed-effect-expectation.v1'));
  await client.startTask('typed-jsonl','Show the public result',false,'profile','tab','direct_local_action',40,[],undefined,'window');
  const first=await client.observeTask('typed-jsonl',observation(1,'Before'));
  const before=await client.observeTask('typed-jsonl',observation(2,'Before'));
  assert.notEqual(first.observationFingerprint,before.observationFingerprint);
  const scope={task_id:'typed-jsonl',profile_id:'profile',tab_id:'tab',window_id:'window',objective_revision:1,generation:2,observation_fingerprint:before.observationFingerprint};
  const context={scope,available_tools:['zoom_set'],scoped_tabs:['tab']};
  const decision=await client.nextTaskAction('typed-jsonl',{profileId:'profile',tabId:'tab'},{provider:'ollama',endpoint:'http://127.0.0.1:'+server.address().port,model:'synthetic'},30000,undefined,undefined,context);
  assert.equal(decision.kind,'action');assert.equal(decision.action.actionType,'native_tool');assert.deepEqual(decision.typedExpectation.proposal,proposal);
  assert.equal(decision.typedExpectation.context.before_fingerprint,before.observationFingerprint);
  const prompt=requests[0].body.messages.at(-1).content;assert.ok(prompt.includes('resource_id=zoom, factor=1.25'));
  await client.discardTaskAction('typed-jsonl',2,decision.action.actionId,'Synthetic proposal not dispatched');
  report.passed=true;report.fingerprintChangesWithBaseline=true;report.typedReceiptCorrelated=true;report.nativeActionDispatched=false;report.fixtureRequests=requests.length;

 }catch(e){report.passed=false;report.error=String(e.stack||e);process.exitCode=1;}
 finally{try{await client?.stop(1500);await close();}catch(e){report.cleanupError=String(e);process.exitCode=1;}report.fixtureRequests=requests.length; report.requests=requests; report.exitCode=owned?.exitCode;report.signal=owned?.signalCode;fs.writeFileSync(path.join(out,process.env.OYVYO_PROBE_RESULT||'result.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));}
})().catch(e=>{console.error(e);process.exitCode=1;});

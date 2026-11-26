const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
assert(process.env.OYVYO_DESTINATION_PRIVACY_DIR);const out=path.resolve(process.env.OYVYO_DESTINATION_PRIVACY_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const binary=path.resolve(process.env.OYVYO_SIDECAR_PATH||'target/release/oyvyo-agent'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const policySource=path.resolve(process.env.OYVYO_DESTINATION_POLICY_SOURCE_SNAPSHOT||'crates/oyvyo-core/src/action_destination.rs');
const report={schemaVersion:1,passed:false,actualSdkRustPolicy:true,syntheticLoopbackPlanner:true,realModel:false,browserActions:0,modelDownloads:0,acceptance:'not-attested',effectivePolicySourcePath:path.relative(process.cwd(),policySource),cases:[],frozenSha256:Object.fromEntries([__filename,binary,'Cargo.lock',policySource,'src/core/rust_sidecar_client.ts','dist/core/rust_sidecar_client.js'].map(p=>[path.relative(process.cwd(),p),sha(p)]))};
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-native-destination-'));let client,server,proposal,calls=0;
const encoded=(value,depth)=>{let text=[...Buffer.from(value)].map(b=>'%'+b.toString(16).padStart(2,'0')).join('');for(let i=1;i<depth;i++)text=text.replace(/%/g,'%25');return text;};
(async()=>{try{
 server=http.createServer((req,res)=>{let body='';req.on('data',c=>{body+=c;if(body.length>200000)req.destroy();});req.on('end',()=>{try{JSON.parse(body);calls++;res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify(proposal)},done:true}));}catch{res.statusCode=400;res.end();}});});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:temp,OYVYO_MODELS_DIR:path.join(temp,'uninstalled-models')}});await client.start();
 const rows=[['public','navigate','https://source.test/public?x=1','allow'],['public-encoded','navigate','https://source.test/public?q='+encoded('public value',3),'allow'],['literal-redacted','navigate','https://source.test/path/[redacted]','deny'],['encoded-redacted','navigate','https://source.test/path/'+encoded('[redacted]',4),'deny'],['malformed-redacted','navigate','https://source.test/bad%ZZ/'+encoded('[redacted]',3),'deny'],['encoded-private-reference','navigate','https://source.test/path/'+encoded('[private-input:v1:'+'a'.repeat(32)+']',3),'deny'],['opaque','navigate','https://source.test/path/'+encoded('public but opaque',12),'deny'],['encoded-link','click','https://source.test/path/'+encoded('[redacted]',4),'ask'],['reference-link','click','https://source.test/path/'+encoded('[private-input:v1:'+'a'.repeat(32)+']',3),'deny']];
 let ordinal=0;
 for(const [mode,type,url,expected] of rows){
  const id='destination-'+(++ordinal),scope={profileId:'fixture-profile',tabId:'fixture-tab'},goal=type==='navigate'?'Open '+url:'Open the current public link';
  proposal={action_type:type,target_id:type==='click'?1:null,x:null,y:null,value:type==='navigate'?url:null,thought:'The requested public destination becomes available',effect_dependency:'independent'};
  await client.startTask(id,goal,false,scope.profileId,scope.tabId,'direct_local_action',10,[{host:'source.test',decision:'allow',reason:'Generic fixture source grant'}]);
  const observed=await client.observeTask(id,{...scope,generation:1,url:'https://source.test',title:'Public',pageText:'Public source available',fields:[],nodes:type==='click'?[{targetId:1,nodeId:'public-link',role:'link',name:'Public link',isActionable:true,boundingBox:{x:20,y:20,width:100,height:30,centerX:70,centerY:35},interactionContext:{document_origin:'https://source.test',destination:url,active:false,control_type:'link',form_action:null,form_method:null,form_role:null,form_name:null,form_fields:[]}}]:[]});
  assert.equal(observed.acceptedNodes,type==='click'?1:0);
  let permission,error,decisionKind;const before=calls;
  try{const decision=await client.nextTaskAction(id,scope,{provider:'ollama',endpoint:'http://127.0.0.1:'+server.address().port,model:'synthetic-destination'},10000);decisionKind=decision.kind;if(mode==='literal-redacted'&&decision.kind==='suspended')permission='deny';else{assert.equal(decision.kind,'action');permission=decision.permission;}}catch(e){error=e.message;permission='deny';}
  const state=await client.getTaskState(id);
  const legacySuspendedControl=mode==='literal-redacted'&&decisionKind==='suspended'&&state.status==='Suspended'&&state.step_count===0;
  const policyDenied=expected==='deny'&&permission==='deny'&&((/redacted_destination_is_not_authority|private_reference_destination_is_not_authority|opaque_action_destination/.test(error||'')&&state.status==='Failed'&&state.step_count===0)||legacySuspendedControl);
  const passed=expected==='deny'?policyDenied:!error&&permission===expected;
  report.cases.push({mode,passed,permission,expected,error,decisionKind,legacySuspendedControl,state:state.status,stepCount:state.step_count,providerCalls:calls-before,syntheticPermissionGrant:true});
  await client.cancelTask(id,'Synthetic case complete; no browser action dispatched');
 }
 report.providerCalls=calls;report.passed=report.cases.every(c=>c.passed);if(!report.passed)process.exitCode=1;
}catch(e){report.error=String(e.stack||e);process.exitCode=1;}finally{
 await client?.stop(5000);if(server?.listening){server.closeAllConnections?.();await new Promise(r=>server.close(r));}fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:50});report.sidecarStopped=true;report.temporaryDataRemoved=!fs.existsSync(temp);
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,failed:report.cases.filter(c=>!c.passed).map(c=>c.mode),error:report.error}));
}})();

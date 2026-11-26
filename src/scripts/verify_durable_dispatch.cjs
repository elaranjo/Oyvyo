/* Real SDK/Rust reservation journal and independent SQLite reader. Planner,
 * permission and physical-owner guard are fixtures. No browser command, model
 * inference, automatic runtime checkpoint hooks or product restore claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {AgentPrivateInputs}=require('../../dist/security/agent_private_input');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-dispatch-reserve-'));let client,plannerCalls=0;
const server=http.createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{try{assert.equal(req.url,'/api/chat');JSON.parse(body);plannerCalls++;res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify({action_type:'click',target_id:1,x:null,y:null,value:null,thought:'The requested public panel becomes visible',effect_dependency:'independent'})},done:true}));}catch(error){res.statusCode=500;res.end(String(error));}});});
const make=()=>new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});
const db=profile=>path.join(root,'profiles',profile,'agent-operational.sqlite3');
const read=(profile,id)=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select payload,checksum,revision from checkpoints where task_id=?',(sys.argv[2],)).fetchone()\nprint(json.dumps({'payload':json.loads(r[0]),'sha256':hashlib.sha256(r[0].encode()).hexdigest(),'checksum':r[1],'revision':r[2]}))",db(profile),id],{encoding:'utf8'}));
async function action(id,profile,storage,planner){
 const scope={profileId:profile,tabId:`tab-${id}`};await client.startTask(id,'Open the requested public panel',false,profile,scope.tabId,'direct_local_action',40,[],undefined,undefined,storage);
 await client.observeTask(id,{...scope,generation:1,url:'https://example.test/',title:'Public',pageText:'Open public panel',fields:[],nodes:[{targetId:1,nodeId:`node-${id}`,role:'button',name:'Open public panel',isActionable:true,boundingBox:{x:1,y:1,width:100,height:30,centerX:51,centerY:16}}]});
 const decision=await client.nextTaskAction(id,scope,planner);assert.equal(decision.kind,'action');
 if(decision.permission==='ask')await client.resolveTaskActionPermission(id,1,decision.action.actionId,true);else assert.equal(decision.permission,'allow');
 const inputs=new AgentPrivateInputs({...scope,url:'https://example.test/'});inputs.bindTask(id);
 return {decision,minimize:inputs.checkpointMinimizer({taskId:id,...scope}),inputs};
}
(async()=>{try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const planner={provider:'ollama',endpoint:`http://127.0.0.1:${server.address().port}`,model:'dispatch-fixture'};
 client=make();assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('agent.checkpoint-dispatch.v1'));
 fs.mkdirSync(path.dirname(db('profile')),{recursive:true,mode:0o700});
 const normal={kind:'normal',profile_id:'profile'},fixture=await action('normal','profile',normal,planner);
 const stateBefore=await client.getTaskState('normal');assert.equal(stateBefore.status,'Executing');
 // A non-action ACK must not be mistaken for absence of the Rust-owned pending action.
 let exactCommit;const request=client.request.bind(client);client.request=async(type,payload,...rest)=>{if(type==='agent_checkpoint'&&payload.checkpoint.phase==='commit'&&payload.dispatch_action_id)exactCommit=structuredClone(payload);return request(type,payload,...rest);};
 const receipt=await client.writeTaskCheckpoint('normal',normal,fixture.minimize,{isCurrent:()=>true,dispatchActionId:fixture.decision.action.actionId});
 const first=read('profile','normal');assert.equal(first.payload.state.stage,'dispatch_reserved');assert.equal(first.payload.state.pending_action_id,fixture.decision.action.actionId);assert.equal(first.sha256,receipt.record_sha256);assert.equal(first.sha256,first.checksum);
 const retry=(await client.request('agent_checkpoint',exactCommit)).payload.result;assert.deepEqual(retry,receipt);assert.equal(read('profile','normal').revision,1);
 await assert.rejects(()=>client.writeTaskCheckpoint('normal',normal,fixture.minimize,{isCurrent:()=>true,dispatchActionId:fixture.decision.action.actionId}));
 await client.writeTaskCheckpoint('normal',normal,fixture.minimize,{isCurrent:()=>true});assert.equal(read('profile','normal').payload.state.stage,'dispatch_reserved');
 const stateAfter=await client.getTaskState('normal');assert.equal(stateAfter.step_count,stateBefore.step_count);assert.equal(stateAfter.last_action,null);fixture.inputs.clear();
 const failedStorage={kind:'normal',profile_id:'failure'},failed=await action('failure','failure',failedStorage,planner);
 await assert.rejects(()=>client.writeTaskCheckpoint('failure',failedStorage,failed.minimize,{isCurrent:()=>true,dispatchActionId:failed.decision.action.actionId}));assert.equal(fs.existsSync(db('failure')),false);
 fs.mkdirSync(path.dirname(db('failure')),{recursive:true,mode:0o700});
 const recoveredWrite=await client.writeTaskCheckpoint('failure',failedStorage,failed.minimize,{isCurrent:()=>true,dispatchActionId:failed.decision.action.actionId});assert.equal(recoveredWrite.revision,1);assert.equal(read('failure','failure').payload.state.stage,'dispatch_reserved');failed.inputs.clear();
 const normalBeforePrivate=read('profile','normal'),privateStorage={kind:'private',profile_id:'profile',partition:'private:session'},privateCase=await action('private','profile',privateStorage,planner);
 const privateReceipt=await client.writeTaskCheckpoint('private',privateStorage,privateCase.minimize,{isCurrent:()=>true,dispatchActionId:privateCase.decision.action.actionId});assert.equal(privateReceipt.revision,1);assert.deepEqual(read('profile','normal'),normalBeforePrivate);privateCase.inputs.clear();
 await client.stop(1500);client=make();assert.equal((await client.start()).state,'ready');assert.equal(await client.getTaskState('normal'),null);assert.deepEqual(read('profile','normal'),normalBeforePrivate);
 const report={passed:true,realSdkRustSqlite:true,independentPythonReadback:true,reservationStageAndActionPersisted:true,exactDigestMatchesDisk:true,nonActionAckHandled:true,exactCommitRetryMetadataOnly:true,freshDuplicateReservationRejected:true,ordinaryCaptureKeepsReservedStage:true,budgetUnchangedByReservation:true,noOperationReportedOrExecuted:true,writeFailureLeavesReservationUnpromoted:true,privateJournalDoesNotTouchNormalRecord:true,normalReservedMetadataSurvivesRestart:true,
  plannerCalls,plannerFixture:true,physicalOwnerFixture:true,permissionFixture:true,automaticRuntimeHooks:false,browserExecution:false,modelInference:false,productTaskRestore:false,
  candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),acceptance:'not-attested'};
 if(process.env.OYVYO_DISPATCH_RESERVATION_REPORT)fs.writeFileSync(process.env.OYVYO_DISPATCH_RESERVATION_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{if(client)await client.stop(1500);await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});

/* Real SDK/Rust with loopback held planner. No model weights/browser actions.
 * Display progress is observed before the actor's operation response. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('../../../..//dist/core/rust_sidecar_client');
const out=__dirname,binary=path.resolve('target/release/oyvyo-agent'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const subjects=[__filename,binary,'dist/core/rust_sidecar_client.js','dist/core/planning_activity.js','src/core/planning_activity.ts','src/core/rust_sidecar_client.ts','crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/protocol.rs','crates/oyvyo-agent-sidecar/src/planning_activity.rs'];
const frozenSha256=Object.fromEntries(subjects.map(p=>[p,sha(p)]));fs.writeFileSync(path.join(out,'native-frozen-before.json'),JSON.stringify({createdAt:new Date().toISOString(),frozenSha256},null,2)+'\n');
const delay=ms=>new Promise(r=>setTimeout(r,ms));async function deadline(p,label){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label)),10000)})])}finally{clearTimeout(timer)}}
const report={passed:false,modelInference:false,browserExecution:false,plannerIsHeldLoopbackFixture:true,trials:[]};
(async()=>{try{for(const mode of ['cancel','release','observer-throws']){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-live-activity-'));fs.mkdirSync(path.join(root,'models'));let client,native,held,resolveProvider,resolveActivity,settled=false,target,providerRequests=0;const responses=new Set(),activities=[];
 const providerReady=new Promise(r=>resolveProvider=r),activityReady=new Promise(r=>resolveActivity=r);
 const server=http.createServer((req,res)=>{let data='';req.on('data',b=>data+=b);req.on('end',()=>{try{assert.equal(req.url,'/api/chat');JSON.parse(data);providerRequests++;held=res;responses.add(res);res.on('close',()=>responses.delete(res));resolveProvider()}catch(e){res.statusCode=500;res.end()}})});
 const row={mode,passed:false,root};report.trials.push(row);
 try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:root,OYVYO_MODELS_DIR:path.join(root,'models')}});assert.equal((await client.start()).state,'ready');native=client.child;assert.ok(client.status.capabilities.includes('agent.live-planning-activity.v1'));
 const request=client.request.bind(client);client.request=(type,payload,...args)=>{if(type==='get_planning_activity'&&!target)target=payload.target_request_id;return request(type,payload,...args)};
 const scope={profileId:'profile',tabId:'tab'};await client.startTask('live','Inspect the public receipt',false,'profile','tab','direct_local_action',20,[]);
 const observed=await client.observeTask('live',{...scope,generation:1,url:'https://example.test/',title:'Public',pageText:'Public receipt',fields:[],nodes:[{targetId:1,nodeId:'public',role:'button',name:'Public',isActionable:true,boundingBox:{x:1,y:1,width:100,height:30,centerX:51,centerY:16}}]});
 const before=structuredClone(client.getTaskRecoveryContext('live')),controller=new AbortController();
 const pending=client.nextTaskAction('live',scope,{provider:'ollama',model:'held-fixture',endpoint:'http://127.0.0.1:'+server.address().port},10000,controller.signal,undefined,undefined,activity=>{
   activities.push({activity,beforeOperationSettled:!settled});resolveActivity();if(mode==='observer-throws')throw Error('Synthetic display listener failure');
 }).then(value=>{settled=true;return {value}},error=>{settled=true;return {error:error.name}});
 await deadline(Promise.all([providerReady,activityReady]),'No in-flight native progress');
 assert.equal(settled,false);assert.equal(providerRequests,1);assert.ok(target);
 const first=activities[0];assert.equal(first.beforeOperationSettled,true);assert.deepEqual(first.activity,{task_id:'live',profile_id:'profile',tab_id:'tab',objective_revision:1,generation:1,observation_fingerprint:observed.observationFingerprint,phase:'external_planning'});
 assert.deepEqual(client.getTaskRecoveryContext('live'),before,'Progress must not advance cached ACK/recovery state');
 assert.deepEqual(await client.request('get_planning_activity',{target_request_id:'foreign'}),{type:'planning_activity',payload:{target_request_id:'foreign',activity:null}});
 if(mode==='cancel')controller.abort();else{held.setHeader('content-type','application/json');held.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify({action_type:'finish',target_id:null,x:null,y:null,value:'Public receipt',thought:'The public receipt is visible.',effect_dependency:'independent'})},done:true}))}
 const result=await deadline(pending,'Planning did not settle');if(mode==='cancel')assert.equal(result.error,'AbortError');else{assert.equal(result.value?.kind,'action');assert.equal(result.value.action.actionType,'finish')}
 const count=activities.length;await delay(450);assert.equal(activities.length,count,'No callbacks after operation retirement');
 assert.equal((await client.request('get_planning_activity',{target_request_id:target})).payload.activity,null);
 const state=await client.getTaskState('live');assert.notEqual(state.status,'Completed');assert.equal(state.step_count,0);
 row.progressBeforeActorReply=true;row.progressDidNotAdvanceHostAcknowledgement=true;row.foreignRequestReturnedNoActivity=true;row.noCallbacksAfterRetirement=true;row.cacheCleared=true;row.proposalIsNotTaskCompletion=true;row.providerRequests=providerRequests;row.activityCallbacks=count;row.actorResult=mode==='cancel'?'AbortError':'finish proposal';
 await client.stop(5000);assert.equal(native.exitCode,0);assert.equal(native.signalCode,null);row.exitCode=0;row.passed=true;
 }finally{await client?.stop(3000);for(const res of responses)res.destroy();server.closeAllConnections();await new Promise(r=>server.close(r));if(!native||native.exitCode===0){fs.rmSync(root,{recursive:true,force:true});row.temporaryRootRemoved=!fs.existsSync(root)}}
 assert.equal(row.temporaryRootRemoved,true);
 }
 assert.ok(Object.entries(frozenSha256).every(([p,h])=>sha(p)===h));report.frozenInputsUnchanged=true;report.passed=true;
}catch(e){report.error=String(e.stack||e);process.exitCode=1}finally{fs.writeFileSync(path.join(out,'native-results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report))}})();

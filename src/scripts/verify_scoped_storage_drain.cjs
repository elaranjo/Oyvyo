/* Active native provider cancellation and serial storage release. Loopback server
 * deliberately withholds its response. No model output or browser execution. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-scoped-drain-'));
let client,awaitRequest;const responses=new Set();
const server=http.createServer((request,response)=>{let body='';request.on('data',chunk=>body+=chunk);request.on('end',()=>{
 assert.equal(request.url,'/api/chat');JSON.parse(body);responses.add(response);response.on('close',()=>responses.delete(response));awaitRequest?.();
});});
const deadline=async(promise,ms)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Scoped storage drain did not complete within fixture deadline')),ms);})]);}finally{clearTimeout(timer);}};
(async()=>{try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const results=[];
 for(const kind of ['private','normal','legacy-private']){
  const directory=path.join(root,kind);fs.mkdirSync(path.join(directory,'profiles/profile'),{recursive:true});
  client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:directory}});
  assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('profile.operational-release-cancellation.v1'));
  const storage=kind==='normal'?{kind:'normal',profile_id:'profile'}:{kind:'private',profile_id:'profile',partition:'private:active'};
  await client.startTask('active','Inspect public results',false,'profile','active','direct_local_action',40,[],undefined,undefined,kind==='legacy-private'?undefined:storage);
  await client.startTask('unrelated','Inspect public results',false,'other','unrelated','direct_local_action',40,[],undefined,undefined,{kind:'private',profile_id:'other',partition:'private:unrelated'});
  await client.writeTaskCheckpoint('active',storage,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
  await client.observeTask('active',{profileId:'profile',tabId:'active',generation:1,url:'https://example.test/',title:'Public fixture',pageText:'Public results are visible',fields:[],nodes:[{targetId:1,nodeId:'public-control',role:'button',name:'Inspect results',isActionable:true,boundingBox:{x:1,y:1,width:100,height:30,centerX:51,centerY:16}}]});
  const received=new Promise(resolve=>awaitRequest=resolve);
  const decision=client.nextTaskAction('active',{profileId:'profile',tabId:'active'},{provider:'ollama',model:'stalled-fixture',endpoint:`http://127.0.0.1:${server.address().port}`},90000).then(value=>({value}),error=>({rejected:true,message:error.message}));
  await deadline(received,5000);assert.equal(responses.size,1);
  await deadline(client.releaseOperationalStorage(storage),5000);
  const outcome=await deadline(decision,1000);assert.equal(outcome.rejected,true);assert.match(outcome.message,/cancelled/i);
  assert.equal((await client.request('agent_get_state',{task_id:'active'})).type,'agent_state_not_found');
  assert.equal((await client.request('agent_get_state',{task_id:'unrelated'})).type,'agent_state');
  // One extra event-loop turn observes the peer's dropped HTTP response stream.
  await deadline(new Promise(resolve=>{const check=()=>responses.size===0?resolve():setTimeout(check,10);check();}),1000);
  results.push({kind,providerRequestObserved:true,cancelledBeforeAnyProviderResponse:true,peerStreamClosed:true,serialReleaseAck:true,taskRemoved:true,unrelatedTaskRetained:true,noActionProposalAccepted:true});
  await client.stop(1500);client=null;
 }
 const report={passed:true,results,realSdkRustLoopbackHttp:true,providerIsStalledFixture:true,fixtureDeadlineMs:5000,deadlineIsNotPerformanceBenchmark:true,readerRaceAndExactFlagScope:'Rust ScopeCancellationRegistry and serial-boundary tests',browserExecution:false,modelInference:false,actualMainActiveTaskDrain:false,acceptance:'not-attested',candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex')};
 if(process.env.OYVYO_SCOPED_DRAIN_REPORT)fs.writeFileSync(process.env.OYVYO_SCOPED_DRAIN_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await client?.stop(1500);for(const response of responses)response.destroy();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});

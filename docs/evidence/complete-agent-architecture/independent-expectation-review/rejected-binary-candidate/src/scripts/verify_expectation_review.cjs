/* Actual SDK/native actor. Planner/reviewer are explicit loopback fixtures;
 * no browser mutation, model quality, UI or installed release claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const [output,candidateFile]=process.argv.slice(2);assert(output&&candidateFile);const out=path.resolve(output);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const candidate=JSON.parse(fs.readFileSync(candidateFile)),binary=path.resolve(candidate.nativeBinary||'target/release/oyvyo-agent'),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const frozen={...candidate.compiledSha256,[__filename]:sha(__filename),[path.resolve(candidateFile)]:sha(candidateFile)};for(const[p,h]of Object.entries(frozen))assert.equal(sha(p),h,p);
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-expectation-review-'));const report={passed:false,temporaryRoot:root,actualSdkNativeActor:true,plannerReviewerFixtures:true,actualBrowser:false,realModels:false,actionsExecuted:0,acceptance:'not-attested',frozenSha256:frozen,cases:[]};
const save=()=>fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');save();
const client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:root}});let server,native,mode,plans=0,reviews=0,hold,notifyReview;
const proposal=thought=>JSON.stringify({action_type:'wait',target_id:null,x:null,y:null,value:null,thought,effect_dependency:'independent'});
const bounded=async(promise,label)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' deadline')),10000);})]);}finally{clearTimeout(timer);}};
(async()=>{try{
 server=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{try{
  const prompt=JSON.parse(body).messages.at(-1).content;let content;
  if(prompt.startsWith('ACTION EXPECTATION REVIEW.')){
   reviews++;const data=JSON.parse(prompt.split('\nDATA: ')[1]);assert.equal(data.context.authorized_goal,'Wait until a public receipt is visible');
   const valid=reviews>1||mode==='positive';content=JSON.stringify({request_sha256:mode==='stale'&&reviews===1?'0'.repeat(64):data.request_sha256,adequate:valid});
   if(mode==='malformed'&&reviews===1)content='{';
   if(mode==='cancel'&&reviews===1){hold=()=>{if(!res.destroyed)res.end(JSON.stringify({message:{content:JSON.stringify({request_sha256:data.request_sha256,adequate:true})}}));};res.on('error',()=>{});notifyReview();return;}
  }else if(prompt.startsWith('Plan one browser action.')){plans++;content=proposal(plans===1&&mode!=='positive'?'Wait for asynchronous results':'Public receipt becomes visible');}
  else throw Error('Unexpected fixture phase');
  res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{content}}));
 }catch(error){res.statusCode=500;res.end('Explicit public fixture rejected unexpected request');report.fixtureError=String(error);save();}});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));assert.equal((await client.start()).state,'ready');native=client.child;
 const planner={provider:'ollama',endpoint:`http://127.0.0.1:${server.address().port}`,model:'explicit-expectation-fixture'};
 for(mode of ['invalid','stale','malformed','uncertain','positive','cancel']){
  plans=0;reviews=0;const id='expectation-'+mode,scope={profileId:'public-profile',tabId:'public-tab'};
  await client.startTask(id,'Wait until a public receipt is visible',false,scope.profileId,scope.tabId,'direct_local_action',40);
  const observation={...scope,generation:1,url:'https://example.test/public',title:'Public receipt',pageText:'Public receipt is loading.',fields:[],nodes:[]};await client.observeTask(id,observation);
  if(mode==='cancel'){
   const controller=new AbortController(),started=new Promise(resolve=>{notifyReview=resolve;});
   const pending=client.nextTaskAction(id,scope,planner,10000,controller.signal);const outcome=pending.then(value=>({value}),error=>({error}));
   await bounded(started,'Review start');controller.abort();const cancelled=await bounded(outcome,'Review cancellation');assert(cancelled.error);hold?.();hold=undefined;
   const state=await client.getTaskState(id);assert.equal(state.step_count,0);assert.equal(state.last_action,null);
   const before=client.getTaskRecoveryContext(id).total_inference;await client.observeTask(id,{...observation,generation:2});mode='positive';plans=0;reviews=0;
   const next=await client.nextTaskAction(id,scope,planner,10000);assert.equal(next.kind,'action');assert.equal(next.action.thought,'Public receipt becomes visible');const after=client.getTaskRecoveryContext(id).total_inference;assert(after.external_attempts>=before.external_attempts+2);
   report.cases.push({mode:'cancel',passed:true,noActionBeforeFreshReview:true,sameTaskResumed:true,budgetNotReset:true});mode='cancel';
  }else{
   const decision=await client.nextTaskAction(id,scope,planner,10000);assert.equal(decision.kind,'action');assert.equal(decision.action.thought,'Public receipt becomes visible',JSON.stringify({mode,decision}));
   assert.equal(reviews,mode==='positive'?1:2);assert.equal(plans,mode==='positive'?1:2);const state=await client.getTaskState(id);assert.equal(state.step_count,1);
   report.cases.push({mode,passed:true,plans,reviews,onlyObservableExpectationAdmitted:true});
  }
  await client.cancelTask(id,'Public fixture completed without browser dispatch');save();
 }
 await client.stop(5000);assert.equal(native.exitCode,0);assert.equal(native.signalCode,null);assert.equal(native.killed,false);report.nativeExitCode=0;report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 hold?.();await client.stop(5000).catch(error=>{report.cleanupError=String(error);report.passed=false;process.exitCode=1;});if(server)await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});report.temporaryRootRemoved=!fs.existsSync(root);report.frozenInputsUnchanged=Object.entries(frozen).every(([p,h])=>sha(p)===h);if(!report.frozenInputsUnchanged){report.passed=false;process.exitCode=1;}save();console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error}));
}})();

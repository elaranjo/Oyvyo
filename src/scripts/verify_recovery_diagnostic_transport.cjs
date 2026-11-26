/* Actual private SDK/Rust transport with no installed models and a synthetic loopback planner/reviewer.
 * Exercises diagnostic opt-in on proposed help redirected to safe investigation, not quality,
 * browser execution, assistance semantics, or the complete recovery scenario. */
const http=require('node:http');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {appendSanitizedDiagnostic}=require('../../dist/security/agent_diagnostics');
const out=process.env.OYVYO_RECOVERY_DIAGNOSTIC_DIR,binary=process.env.OYVYO_SIDECAR_PATH;
assert.ok(out&&!fs.existsSync(out));assert.ok(binary&&fs.existsSync(binary));fs.mkdirSync(out,{recursive:true});
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,binary,'src/core/rust_sidecar_client.ts','src/core/recovery_context.ts','src/core/browser_task_runtime.ts','src/security/agent_diagnostics.ts','crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/protocol.rs','crates/oyvyo-agent-sidecar/src/recovery_diagnostics.rs','crates/oyvyo-agent-sidecar/src/operational_task.rs','dist/core/rust_sidecar_client.js','dist/core/recovery_context.js','dist/core/browser_task_runtime.js','dist/security/agent_diagnostics.js'];
const report={passed:false,actualNativeSdkRust:true,realModelInference:false,browserActions:0,providerCalls:0,syntheticLoopbackProvider:true,modelDownloads:0,acceptance:'not-attested',frozenSha256:Object.fromEntries(files.map(p=>[p,sha(p)]))};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-diagnostic-'));
const longGoal=process.env.OYVYO_REVIEW_LONG_GOAL==='1';report.longAuthorizedGoalContext=longGoal;
const fact='The public source is available for inspection.',goal=longGoal?'Inspect only the current public source. '.repeat(58)+'FINAL CONSTRAINT: never export private values 🦜.':'Inspect the current public result without submitting.';report.goalUtf8Bytes=Buffer.byteLength(goal);
const server=http.createServer((request,response)=>{let body='';request.on('data',chunk=>{body+=chunk;if(body.length>100000)request.destroy();});request.on('end',()=>{
 try {report.providerCalls++;const input=JSON.parse(body),prompt=input.messages.at(-1).content;
  const action={action_type:'wait',target_id:null,x:null,y:null,value:null,thought:'The current public source remains available for inspection',effect_dependency:'independent'};
  let output;if(prompt.startsWith('ASSISTANCE ELIGIBILITY REVIEW.')){
   const data=JSON.parse(prompt.split('\nDATA: ')[1]);if(longGoal){assert.ok(Buffer.byteLength(goal)>2200);assert.equal(data.authorized_goal,goal);assert.equal(data.context_coverage.authorized_goal_partial,false);assert.equal(data.context_coverage.page.status,'provided');for(const limitation of ['text_limit','inaccessible_frames','possible_virtualization'])assert.ok(data.context_coverage.page.limitations.includes(limitation));report.reviewGoalPreserved=true;report.reviewCoverage=data.context_coverage;}output={schema_version:1,task_id:data.task_id,profile_id:data.profile_id,tab_id:data.tab_id,objective_revision:data.objective_revision,generation:data.generation,observation_fingerprint:data.observation_fingerprint,
    verdict:'investigate',dependency:null,quote:fact,question:null,next_action:action,explanation:'The current public source supports a safe independent investigation without asking the user.'};
  }else output={...action,action_type:'request_help',value:'Which public detail should be inspected?',thought:'A public detail remains to be examined'};
  response.setHeader('content-type','application/json');response.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify(output)},done:true}));
 }catch(error){report.providerError=error.name;response.statusCode=500;response.end('fixture failed');}
 });});
const client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:temp,OYVYO_MODELS_DIR:path.join(temp,'no-installed-models')}});
(async()=>{try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 await client.start();assert.ok(client.status.capabilities.includes('agent.recovery-diagnostics.v1'));
 const id='diagnostic-task',scope={profileId:'diagnostic-profile',tabId:'diagnostic-tab'};
 await client.startTask(id,goal,false,scope.profileId,scope.tabId,'direct_local_action',20,[]);
 assert.equal(client.getTaskRecoveryContext(id).failure_breakdown.diagnostic_trace,undefined);
 await client.observeTask(id,{...scope,generation:1,url:'https://example.test',title:'Public',pageText:fact,fields:[],nodes:[],...(longGoal?{content:{schema_version:1,source_utf16_units:fact.length+1000,observed_utf16_units:fact.length,selected_utf16_units:fact.length,selection:'prefix',document_sha256:crypto.createHash('sha256').update(fact).digest('hex'),query_sha256:'b'.repeat(64),limitations:['text_limit','inaccessible_frames','possible_virtualization'],omitted_fields:0}}:{})});
 const decision=await client.nextTaskAction(id,scope,{provider:'ollama',endpoint:`http://127.0.0.1:${server.address().port}`,model:'synthetic-diagnostic'},10000);
 assert.equal(decision.kind,'action');assert.equal(decision.action.actionType,'wait');
 const trace=decision.recovery.failure_breakdown.diagnostic_trace;assert.equal(trace.schema_version,1);assert.equal(trace.omitted,0);
 assert.ok(trace.events.some(event=>event.decision==='proposed'&&event.reason==='assistance_proposal'));
 assert.ok(trace.events.some(event=>event.decision==='investigate'&&event.reason==='safe_current_investigation'));assert.ok(trace.events.some(event=>event.decision==='escalate'&&event.reason==='external_planning_requested'));assert.equal(trace.events.length,3);assert.equal(report.providerCalls,2);
 for(const event of trace.events)appendSanitizedDiagnostic(path.join(out,'session.jsonl'),{event:'rust-recovery-decision',source:'rust_controller',taskId:id,profileId:scope.profileId,tabId:scope.tabId,objectiveRevision:decision.recovery.objective_revision,generation:decision.recovery.observation_generation,diagnosticSequence:event.sequence,controllerTimestampMs:event.at_ms,decision:event.decision,reason:event.reason});
 const rows=fs.readFileSync(path.join(out,'session.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));assert.equal(rows.length,trace.events.length);assert.ok(rows.every(row=>row.source==='rust_controller'&&row.taskId!==id));
 const state=await client.getTaskState(id);assert.equal(state.status,'Executing');
 assert.equal(client.getTaskRecoveryContext(id).failure_breakdown.diagnostic_trace,undefined);
 report.trace=trace;report.investigationProposedWithoutExecution=true;report.ordinaryMetadataHasNoTrace=true;report.actionBudgetUsed=decision.recovery.action_budget_used;report.actionBudgetLimit=decision.recovery.action_budget_limit;
 report.passed=true;
 }catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 await client.stop(1500);server.closeAllConnections?.();if(server.listening)await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{recursive:true,force:true});report.temporaryDataRemoved=true;report.sidecarStopped=true;
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,error:report.error,events:report.trace?.events}));
 }})();

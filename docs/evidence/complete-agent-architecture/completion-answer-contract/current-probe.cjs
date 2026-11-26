/* Protocol proof with synthetic public evidence. No browser, model or task-quality claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const out=path.resolve(process.env.OYVYO_COMPLETION_ANSWER_REPORT_DIR),binary=path.resolve(process.env.OYVYO_SIDECAR_PATH);
assert.ok(process.env.OYVYO_COMPLETION_ANSWER_REPORT_DIR&&fs.existsSync(binary));fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=['src/core/completion_answer.ts','src/core/rust_sidecar_client.ts','crates/oyvyo-core/src/types.rs','crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/operational_persistence.rs','dist/core/completion_answer.js','dist/core/rust_sidecar_client.js',__filename];
const report={schemaVersion:1,passed:false,candidateSha256:sha(binary),frozenSha256:Object.fromEntries(files.map(p=>[path.isAbsolute(p)?path.relative(process.cwd(),p):p,sha(p)])),actualSdkRust:true,syntheticPageEvidence:true,browser:false,modelInference:false,renderedUi:false,acceptance:'not-attested',cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-answer-contract-')),client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:root}});
(async()=>{try{
 assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('agent.completion-answer.v1'));
 const scope={profileId:'answer-profile',tabId:'answer-tab'},quote='Categoria Cobalto: tarifa 37 unidades.';
 for(const legacy of [false,true]){
  const taskId=legacy?'legacy-answer':'typed-answer';await client.startTask(taskId,'Informe a tarifa pública',false,scope.profileId,scope.tabId,'direct_local_action',4,[],undefined,'answer-window');
  const observed=await client.observeTask(taskId,{...scope,generation:1,url:'https://public.invalid/',title:'Public source',pageText:quote,fields:[],nodes:[]});
  const evidence=[{generation:1,source:'page_observation',fingerprint:observed.observationFingerprint}];
  const assessment={taskId,objectiveRevision:1,generation:1,observationFingerprint:observed.observationFingerprint,completed:true,status:'complete',assessor:'local_reasoning',evidence,quote,explanation:'INTERNAL_VERIFIER_REASONING_ONLY'};
  if(!legacy){
   for(const [name,answer,completed]of [['version',{schema_version:2,text:'Public'},true],['blank',{schema_version:1,text:' '},true],['nul',{schema_version:1,text:'A\0B'},true],['oversize',{schema_version:1,text:'x'.repeat(4001)},true],['pending-answer',{schema_version:1,text:'Public'},false]]){
    const wire={task_id:taskId,objective_revision:1,action_id:null,generation:1,observation_fingerprint:observed.observationFingerprint,completed,status:completed?'complete':'pending',reconciliation_version:1,next_requirement:completed?null:{kind:'observation',missing_delivery:'Public source',next_step:'Inspect current evidence'},assessor:'local_reasoning',evidence,quote,explanation:assessment.explanation,answer};
    const rejected=await client.request('agent_completion_assessment',{task_id:taskId,assessment:wire});assert.equal(rejected.type,'agent_rejected',name);assert.equal((await client.getTaskState(taskId)).status,'Planning');report.cases.push({name,nativeRejected:true,stateUnchanged:true});
   }
   // A per-field character ceiling does not enlarge the existing aggregate
   // protocol byte budget. Its validation error must also leave state intact.
   await assert.rejects(client.assessTaskCompletion({...assessment,answer:{schemaVersion:1,text:'🧭'.repeat(4000)}}),/payload limit/);
   assert.equal((await client.getTaskState(taskId)).status,'Planning');report.cases.push({name:'aggregate-payload',nativeRejected:true,stateUnchanged:true});
   assessment.answer={schemaVersion:1,text:'A tarifa da categoria Cobalto é 37 unidades. 🧭'};
  }
  const result=await client.assessTaskCompletion(assessment);assert.equal(result.completed,true);assert.equal(result.state.status,'Completed');report.cases.push({name:legacy?'legacy-omitted-field':'separate-versioned-answer',completed:true});
 }
 await client.stop(1500);report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{await client.stop(1500);fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');fs.rmSync(root,{recursive:true,force:true});console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error,acceptance:report.acceptance}));}})();

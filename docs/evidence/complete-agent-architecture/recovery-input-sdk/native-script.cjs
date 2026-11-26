/* SDK/native input recovery with independent SQLite reads. Assessments and
 * minimizer are explicit fixtures; no model/browser/UI or raw private values. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH,out=process.env.OYVYO_RECOVERY_SDK_REPORT_DIR;assert.ok(binary&&out);fs.mkdirSync(out,{recursive:true});
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-reference-'));let client;
const sourcePaths=['crates/oyvyo-core/src/runtime.rs','crates/oyvyo-agent-sidecar/src/operational_recovery_admission.rs','crates/oyvyo-agent-sidecar/src/operational_persistence.rs','crates/oyvyo-agent-sidecar/src/operational_task.rs','crates/oyvyo-agent-sidecar/src/main.rs','src/core/operational_recovery.ts','src/core/rust_sidecar_client.ts'];
const report={schemaVersion:1,scriptSha256:sha(__filename),binarySha256:sha(binary),sourceSha256:Object.fromEntries(sourcePaths.map(p=>[p,sha(p)])),acceptance:'not-attested',nativeRpc:true,sdkReentry:true,modelsBrowserUi:false,assessmentsAndMinimizerAreFixtures:true,compiledSha256:Object.fromEntries(['dist/core/operational_recovery.js','dist/core/rust_sidecar_client.js'].map(p=>[p,sha(p)]))};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const file=path.join(root,'profiles/profile/agent-operational.sqlite3'),storage={kind:'normal',profile_id:'profile'};
const read=()=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select revision,payload,checksum,previous_payload,previous_checksum from checkpoints where task_id=?',('recover',)).fetchone()\nprint(json.dumps(r))",file],{encoding:'utf8'}));
const open=async()=>{client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});assert.equal((await client.start()).state,'ready');};
(async()=>{try{
 fs.mkdirSync(path.dirname(file),{recursive:true});await open();
 const oldRef=`[private-input:v1:${'b'.repeat(32)}]`,newRef=`[private-input:v1:${'a'.repeat(32)}]`;
 await client.startTask('recover',`Find ${oldRef}`,false,'profile','old-tab','direct_local_action',40,[],undefined,'old-window',storage);
 await client.writeTaskCheckpoint('recover',storage,text=>({text:text.replaceAll(oldRef,'[redacted]'),needs_user_input:text.includes(oldRef)}),{isCurrent:()=>true});
 await client.stop(1500);await open();const entry=(await client.listOperationalRecovery('profile')).entries[0];assert.ok(entry.needs_user_input&&!entry.active_owner);
 const admission={attempt_id:crypto.randomUUID(),profile_id:'profile',objective_revision:entry.objective_revision,revision:entry.revision,record_sha256:entry.record_sha256,target:{profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'},cloud_enabled:false,decision:'recover',expected_budget:entry.budget,expected_stage:entry.stage,expected_missing_input:true,reentry:{objective:entry.objective.replaceAll('[redacted]',newRef)}};
 const before=read();
 await assert.rejects(client.admitOperationalRecovery('profile',entry,admission.target,false,undefined,{objective:`Buy ${newRef}`}),/input references/);assert.deepEqual(read(),before);
 const aborted=client.createOperationalRecoveryAttempt('profile',entry,admission.target,false,admission.reentry),cancel=new AbortController();cancel.abort();
 await assert.rejects(client.admitOperationalRecoveryAttempt(aborted,cancel.signal));assert.deepEqual(read(),before);
 assert.equal((await client.abandonOperationalRecoveryAttempt(aborted)).stage,'not_admitted');assert.deepEqual(read(),before);
 const handle=client.createOperationalRecoveryAttempt('profile',entry,admission.target,false,admission.reentry);
 const accepted=await client.admitOperationalRecoveryAttempt(handle);assert.equal(accepted.needs_user_input,false);assert.deepEqual(accepted.budget,entry.budget);
 assert.equal((await client.getTaskState('recover')).status,'Suspended');
 const claimed=read();assert.equal(claimed[0],before[0]+1);assert.ok(!JSON.stringify(claimed).includes('[private-input:'));assert.equal(JSON.parse(claimed[1]).state.objective.needs_user_input,true);
 const observed=await client.observeRecoveredTask('recover','fresh-window',{profileId:'profile',tabId:'fresh-tab',generation:accepted.observation_floor+1,url:'https://example.test/current',title:'Public',pageText:'The public result remains pending',fields:[],nodes:[]});
 const context=await client.getRecoveryAssessmentContext('recover','fresh-window');assert.equal(context.needs_user_input,false);assert.equal(context.objective,admission.reentry.objective);assert.equal(context.awaiting_historical_effect,false);
 const goal=await client.assessRecoveredTaskGoal('fresh-window',{taskId:'recover',objectiveRevision:entry.objective_revision,generation:observed.generation,observationFingerprint:observed.observationFingerprint,completed:false,status:'pending',assessor:'local_reasoning',evidence:[{generation:observed.generation,source:'page_observation',fingerprint:observed.observationFingerprint}],quote:null,explanation:'Explicit independent assessment fixture; public delivery remains pending',nextRequirement:{kind:'observation',missing_delivery:'Public result',next_step:'Read fresh public evidence'}});
 const finalized=await client.finalizeOperationalRecovery('recover','fresh-window',goal,null,text=>({text:text.replaceAll(newRef,'[redacted]'),needs_user_input:text.includes(newRef)}),{isCurrent:()=>true});
 assert.equal(finalized.state.status,'Planning');const committed=read();assert.equal(committed[0],claimed[0]+1);assert.ok(!JSON.stringify(committed).includes('[private-input:'));assert.equal(JSON.parse(committed[1]).state.objective.needs_user_input,true);assert.deepEqual(JSON.parse(committed[1]).state.budget,entry.budget);
 const retired=await client.abandonOperationalRecoveryAttempt(handle);assert.equal(retired.stage,'finalized');assert.deepEqual(read(),committed);
 await client.stop(1500);await open();const offered=(await client.listOperationalRecovery('profile')).entries[0];assert.ok(offered.needs_user_input&&!offered.active_owner);assert.deepEqual(offered.budget,entry.budget);assert.deepEqual(read(),committed);

 report.passed=true;report.proof={changedGoalRejectedBeforeWrite:true,cancelledBeforeClaimNoWrite:true,suspendedAdmission:true,freshObservationAndContext:true,pendingAssessmentFixture:true,durableFinalizationPlanning:true,unchangedBudget:true,noReferencesInCurrentOrBackup:true,exactRetirementNoWrite:true,restartRequiresInputAgain:true};
}catch(error){report.passed=false;report.failure=String(error.message);process.exitCode=1;}finally{await client?.stop(1500).catch(()=>{});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));fs.rmSync(root,{recursive:true,force:true});}})();

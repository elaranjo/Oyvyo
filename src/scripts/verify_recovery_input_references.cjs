/* Native private RPC plus independent SQLite read. No models, browser/UI or
 * SDK re-entry support is claimed; the raw request is confined to this probe. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH,out=process.env.OYVYO_RECOVERY_REFERENCE_REPORT_DIR;assert.ok(binary&&out);fs.mkdirSync(out,{recursive:true});
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-reference-'));let client;
const sourcePaths=['crates/oyvyo-core/src/runtime.rs','crates/oyvyo-agent-sidecar/src/operational_recovery_admission.rs','crates/oyvyo-agent-sidecar/src/operational_persistence.rs','crates/oyvyo-agent-sidecar/src/operational_task.rs'];
const report={schemaVersion:1,scriptSha256:sha(__filename),binarySha256:sha(binary),sourceSha256:Object.fromEntries(sourcePaths.map(p=>[p,sha(p)])),acceptance:'not-attested',nativeRpc:true,modelsBrowserUi:false};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const file=path.join(root,'profiles/profile/agent-operational.sqlite3'),storage={kind:'normal',profile_id:'profile'};
const read=()=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select revision,payload,checksum,previous_payload,previous_checksum from checkpoints where task_id=?',('recover',)).fetchone()\nprint(json.dumps(r))",file],{encoding:'utf8'}));
const open=async()=>{client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});assert.equal((await client.start()).state,'ready');};
const raw=(type,payload)=>new Promise((resolve,reject)=>{
 const child=client.child,id=`reference-${crypto.randomUUID()}`;let buffer='';
 const finish=(error,value)=>{clearTimeout(timer);child.stdout.off('data',receive);error?reject(error):resolve(value);};
 const receive=chunk=>{buffer+=chunk.toString();let n;while((n=buffer.indexOf('\n'))>=0){const row=JSON.parse(buffer.slice(0,n));buffer=buffer.slice(n+1);if(row.request_id===id){finish(null,row.response);return;}}};
 const timer=setTimeout(()=>finish(new Error('Native input reply missing')),10000);child.stdout.on('data',receive);
 child.stdin.write(JSON.stringify({protocol_version:2,request_id:id,include_task_acknowledgement:true,type,payload})+'\n');
});
(async()=>{try{
 fs.mkdirSync(path.dirname(file),{recursive:true});await open();
 const oldRef=`[private-input:v1:${'b'.repeat(32)}]`,newRef=`[private-input:v1:${'a'.repeat(32)}]`;
 await client.startTask('recover',`Find ${oldRef}`,false,'profile','old-tab','direct_local_action',40,[],undefined,'old-window',storage);
 await client.writeTaskCheckpoint('recover',storage,text=>({text:text.replaceAll(oldRef,'[redacted]'),needs_user_input:text.includes(oldRef)}),{isCurrent:()=>true});
 await client.stop(1500);await open();const entry=(await client.listOperationalRecovery('profile')).entries[0];assert.ok(entry.needs_user_input&&!entry.active_owner);
 const admission={attempt_id:crypto.randomUUID(),profile_id:'profile',objective_revision:entry.objective_revision,revision:entry.revision,record_sha256:entry.record_sha256,target:{profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'},cloud_enabled:false,decision:'recover',expected_budget:entry.budget,expected_stage:entry.stage,expected_missing_input:true,reentry:{objective:entry.objective.replaceAll('[redacted]',newRef)}};
 const before=read();const bad=await raw('agent_recovery_admit',{task_id:'recover',admission:{...admission,reentry:{objective:`Buy ${newRef}`}}});assert.equal(bad.type,'agent_rejected');assert.deepEqual(read(),before);
 const accepted=await raw('agent_recovery_admit',{task_id:'recover',admission});assert.equal(accepted.type,'agent_recovery_admitted');assert.equal(accepted.payload.state.status,'Suspended');assert.equal(accepted.payload.receipt.needs_user_input,false);assert.deepEqual(accepted.payload.receipt.budget,entry.budget);
 const claimed=read();assert.equal(claimed[0],before[0]+1);assert.ok(!JSON.stringify(claimed).includes('[private-input:'));assert.equal(JSON.parse(claimed[1]).state.objective.needs_user_input,true);
 const retired=await raw('operational_recovery_abandon',{task_id:'recover',admission});assert.equal(retired.type,'operational_recovery_abandoned');assert.equal(retired.payload.receipt.stage,'admitted');assert.deepEqual(read(),claimed);
 await client.stop(1500);await open();const offered=(await client.listOperationalRecovery('profile')).entries[0];assert.ok(offered.needs_user_input&&!offered.active_owner);assert.deepEqual(offered.budget,entry.budget);assert.deepEqual(read(),claimed);
 report.passed=true;report.proof={changedGoalRejectedBeforeWrite:true,suspendedAdmission:true,unchangedBudget:true,noReferencesInCurrentOrBackup:true,exactRetirementNoWrite:true,restartRequiresInputAgain:true};
}catch(error){report.passed=false;report.failure=String(error.message);process.exitCode=1;}finally{await client?.stop(1500).catch(()=>{});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));fs.rmSync(root,{recursive:true,force:true});}})();

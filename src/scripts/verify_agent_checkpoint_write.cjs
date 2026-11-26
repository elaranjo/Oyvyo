/* Native SDK/Rust/SQLite metadata proof. No browser execution, live privacy registry,
 * runtime checkpoint hooks or AgentTask restoration claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {minimizeCheckpointText}=require('../../dist/core/operational_checkpoint');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-checkpoint-write-'));
const profile='checkpoint-profile',normalId='checkpoint-normal',privateId='checkpoint-private';
const normal={kind:'normal',profile_id:profile},privateStorage={kind:'private',profile_id:profile,partition:'private:write-probe'};
const database=path.join(root,'profiles',profile,'agent-operational.sqlite3');
// Provision the owned fixture profile, as the host profile manager does. The writer never creates a profile.
fs.mkdirSync(path.dirname(database),{recursive:true,mode:0o700});
const secret='CHECKPOINT_WRITE_SECRET',goal=`Inspect ${secret} using [private-input:expired]`;
let client;const make=()=>new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});
function read() {
 const script="import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select task_id,revision,payload,checksum from checkpoints order by task_id').fetchall()\nprint(json.dumps({'version':c.execute('pragma user_version').fetchone()[0],'kind':c.execute('select record_kind from scope').fetchone()[0],'rows':[{'id':x[0],'revision':x[1],'payload':json.loads(x[2]),'sha256':hashlib.sha256(x[2].encode()).hexdigest(),'checksum':x[3]} for x in r]}))";
 return JSON.parse(execFileSync('python3',['-c',script,database],{encoding:'utf8'}));
}
(async()=>{try{
 client=make();assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('agent.checkpoint-write.v1'));
 await client.startTask(normalId,goal,false,profile,'normal-tab','direct_local_action');let preparationSawNoDisk=false;
 const receipt=await client.writeTaskCheckpoint(normalId,normal,value=>{assert.equal(fs.existsSync(database),false);preparationSawNoDisk=true;return{text:value.replaceAll(secret,'[redacted]'),needs_user_input:false};},{isCurrent:()=>true});
 assert.equal(receipt.revision,1);const first=read();assert.equal(first.version,2);assert.equal(first.kind,'native-agent-task-v1');assert.equal(first.rows.length,1);
 const row=first.rows[0];assert.equal(row.id,normalId);assert.equal(row.sha256,receipt.record_sha256);assert.equal(row.checksum,row.sha256);assert.equal(row.payload.state.budget.action_used,0);assert.equal(row.payload.state.objective.needs_user_input,true);
 assert.ok(!JSON.stringify(first).includes(secret));assert.ok(!JSON.stringify(first).includes('[private-input:'));
 const prepared=(await client.request('agent_checkpoint',{task_id:normalId,checkpoint:{phase:'prepare',storage:normal}})).payload.result;
 const commit={phase:'commit',storage:normal,source_sha256:prepared.source_sha256,expected_revision:prepared.expected_revision,texts:prepared.texts.map(value=>minimizeCheckpointText(value,{text:value.replaceAll(secret,'[redacted]'),needs_user_input:false}))};
 const accepted=(await client.request('agent_checkpoint',{task_id:normalId,checkpoint:commit})).payload.result;
 const retried=(await client.request('agent_checkpoint',{task_id:normalId,checkpoint:commit})).payload.result;assert.deepEqual(retried,accepted);assert.equal(accepted.revision,2);assert.equal(read().rows[0].revision,2);
 const stale=(await client.request('agent_checkpoint',{task_id:normalId,checkpoint:{phase:'prepare',storage:normal}})).payload.result;
 await client.setTaskStrategy(normalId,'Inspect a different public region');
 const rejected=await client.request('agent_checkpoint',{task_id:normalId,checkpoint:{...commit,source_sha256:stale.source_sha256,expected_revision:stale.expected_revision}});assert.equal(rejected.type,'agent_rejected');assert.equal(rejected.payload.code,'checkpoint_write_rejected');assert.equal(read().rows[0].revision,2);
 const normalBeforePrivate=read();
 await client.startTask(privateId,goal,false,profile,'private-tab','direct_local_action');
 const privateReceipt=await client.writeTaskCheckpoint(privateId,privateStorage,value=>({text:value.replaceAll(secret,'[redacted]'),needs_user_input:false}),{isCurrent:()=>true});assert.equal(privateReceipt.revision,1);
 assert.deepEqual(read(),normalBeforePrivate);assert.equal(read().rows.length,1);assert.equal(read().rows[0].id,normalId);
 const beforeStop=read();await client.stop(1500);client=make();assert.equal((await client.start()).state,'ready');assert.deepEqual(read(),beforeStop);assert.equal(await client.getTaskState(normalId),null);
 await client.startTask(privateId,goal,false,profile,'private-tab','direct_local_action');
 const emptyPrivate=(await client.request('agent_checkpoint',{task_id:privateId,checkpoint:{phase:'prepare',storage:privateStorage}})).payload.result;assert.equal(emptyPrivate.expected_revision,0);
 const report={passed:true,actualSdkRustSqlite:true,independentPythonReadback:true,preparationSawNoDisk,normalCommitRevision:receipt.revision,metadataOnlyRetryRevision:accepted.revision,sourceChangeRejected:true,
  exactRecordDigestMatchesDisk:true,normalSchemaVersion:first.version,normalRecordKind:first.kind,privateOperationalCheckpointMemoryOnly:true,privateRevisionResetsAfterProcessRestart:true,
  privateRestartUsesNewTask:true,normalRecordSurvivesRestart:true,automaticAgentTaskRestore:false,liveHostPrivacyRegistry:false,runtimeHooks:false,modelInference:false,browserExecution:false,
  actionBudgetUsed:row.payload.state.budget.action_used,rawKnownValueOnDisk:false,opaqueReferencesOnDisk:false,candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),acceptance:'not-attested'};
 if(process.env.OYVYO_CHECKPOINT_WRITE_REPORT)fs.writeFileSync(process.env.OYVYO_CHECKPOINT_WRITE_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
 }finally{if(client)await client.stop(1500);fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});

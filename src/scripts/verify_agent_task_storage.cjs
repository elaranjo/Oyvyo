/* Admission and checkpoint-destination proof with real SDK/Rust and an independent
 * SQLite reader. L2 write/read isolation is exercised in Rust tests, not by this probe.
 * No automatic checkpoint hooks, restoration, full private lifecycle or model claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-task-storage-'));
const normal={kind:'normal',profile_id:'profile'},privateMode={kind:'private',profile_id:'profile',partition:'private:session'};
const db=path.join(root,'state','browser-state.sqlite3');
const client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});
const read=()=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nprint(json.dumps([r[0] for r in c.execute(\"select name from sqlite_master where type='table' order by name\")]))",db],{encoding:'utf8'}));
const start=(id,mode)=>client.startTask(id,'Inspect current evidence',false,'profile',id,'direct_local_action',40,[],undefined,undefined,mode);
(async()=>{try{
 assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('agent.task-storage.v1'));
 const before=read();assert.ok(!before.includes('session_checkpoints'));
 await start('private',privateMode);await start('unspecified');assert.deepEqual(read(),before);
 const rebound=await client.request('agent_start',{task_id:'private',instruction:'Inspect current evidence',cloud_enabled:false,profile_id:'profile',tab_id:'private',storage_scope:normal});
 assert.equal(rebound.type,'agent_rejected');assert.equal(rebound.payload.code,'task_storage_mismatch');
 const wrongDestination=await client.request('agent_checkpoint',{task_id:'private',checkpoint:{phase:'prepare',storage:normal}});
 assert.equal(wrongDestination.type,'agent_rejected');
 const privateReceipt=await client.writeTaskCheckpoint('private',privateMode,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
 assert.equal(privateReceipt.revision,1);assert.deepEqual(read(),before);
 await start('normal',normal);assert.ok(read().includes('session_checkpoints'));assert.ok(read().includes('verified_agent_experiences'));
 const report={passed:true,realSdkRust:true,independentPythonReadback:true,privateAndUnspecifiedAdmissionOpenNoNormalL2:true,normalAdmissionOpensConfiguredL2:true,modeImmutable:true,crossModeCheckpointRejected:true,privateCheckpointMemoryOnly:true,
  l2WritesAndReadsProvedBy:'Rust task_storage_private_and_unspecified_never_read_or_write_normal_l2 test',automaticRuntimeHooks:false,taskRestore:false,fullPrivateLifecycle:false,modelInference:false,browserExecution:false,
  candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),acceptance:'not-attested'};
 if(process.env.OYVYO_TASK_STORAGE_REPORT)fs.writeFileSync(process.env.OYVYO_TASK_STORAGE_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await client.stop(1500);fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});

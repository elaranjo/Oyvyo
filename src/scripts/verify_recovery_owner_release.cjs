/* Real native restart/admission/CAS token checks and independent SQLite reader.
 * Local models remain unloaded; no browser command, reconciliation or product UI. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-release-'));let client;
const file=path.join(root,'profiles/profile/agent-operational.sqlite3');
const read=()=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select revision,payload,checksum from checkpoints where task_id=?',('recover',)).fetchone()\nassert hashlib.sha256(r[1].encode()).hexdigest()==r[2]\nprint(json.dumps({'revision':r[0],'payload':json.loads(r[1]),'sha256':r[2]}))",file],{encoding:'utf8'}));
const make=()=>new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});
(async()=>{try{
 fs.mkdirSync(path.dirname(file),{recursive:true});client=make();assert.equal((await client.start()).state,'ready');
 const storage={kind:'normal',profile_id:'profile'},oldScope={profileId:'profile',tabId:'old-tab'};
 await client.startTask('recover','Inspect public results',false,'profile','old-tab','direct_local_action',40,[],undefined,'old-window',storage);
 await client.observeTask('recover',{...oldScope,generation:5,url:'https://example.test/',title:'Public',pageText:'Public results',fields:[],nodes:[]});
 const unavailable=await client.nextTaskAction('recover',oldScope);assert.equal(unavailable.kind,'suspended');
 await client.writeTaskCheckpoint('recover',storage,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
 const original=read();assert.ok(original.payload.state.budget.planning_used>0);
 await client.stop(1500);client=make();assert.equal((await client.start()).state,'ready');
 const entry=(await client.listOperationalRecovery('profile')).entries[0];assert.equal(entry.active_owner,false);
 const target={profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'};
 await assert.rejects(()=>client.admitOperationalRecovery('profile',{...entry,revision:entry.revision+1},target));
 await assert.rejects(()=>client.admitOperationalRecovery('profile',{...entry,budget:{...entry.budget,planning_used:0}},target));
 assert.equal(await client.getTaskState('recover'),null);assert.deepEqual(read(),original);
 await client.startTask('owner','Inspect public results',false,'profile','fresh-tab','direct_local_action',40,[],undefined,'fresh-window',storage);
 await assert.rejects(()=>client.admitOperationalRecovery('profile',entry,target));assert.deepEqual(read(),original);
 await client.cancelTask('owner');
 const receipt=await client.admitOperationalRecovery('profile',entry,target);
 assert.equal(receipt.claimed_revision,entry.revision+1);assert.equal(receipt.observation_floor,5);assert.deepEqual(receipt.budget,entry.budget);
 assert.deepEqual(client.taskStorageScopes.get('recover'),storage);assert.equal(client.taskContexts.get('recover').tab_id,'fresh-tab');assert.equal(client.taskContexts.get('recover').observation_generation,0);
 const claimed=read();assert.equal(claimed.revision,receipt.claimed_revision);assert.equal(claimed.sha256,receipt.claimed_sha256);assert.equal(claimed.payload.state.disposition,'suspended');
 assert.equal((await client.getTaskState('recover')).status,'Suspended');
 const retry=await client.admitOperationalRecovery('profile',entry,target);assert.deepEqual(retry,receipt);assert.deepEqual(read(),claimed);

 const binding={schema_version:1,window_id:'fresh-window',objective_revision:receipt.source.objective_revision,claimed_revision:receipt.claimed_revision,claimed_sha256:receipt.claimed_sha256};
 const wrong=structuredClone(receipt);wrong.source.target.window_id='other-window';await assert.rejects(()=>client.releaseOperationalRecovery(wrong));assert.deepEqual(read(),claimed);
 await client.releaseOperationalRecovery(receipt);assert.deepEqual(read(),claimed);assert.equal(client.taskContexts.has('recover'),false);assert.equal(client.taskStorageScopes.has('recover'),false);assert.equal(client.recoveryAdmissions.has('recover'),false);assert.equal(await client.getTaskState('recover'),null);
 const released=(await client.listOperationalRecovery('profile')).entries[0];assert.equal(released.active_owner,false);assert.equal(released.revision,claimed.revision);assert.equal(released.record_sha256,claimed.sha256);assert.deepEqual(released.budget,entry.budget);
 await client.startTask('replacement-owner','Inspect public results',false,'profile','fresh-tab','direct_local_action',40,[],undefined,'fresh-window',storage);await client.cancelTask('replacement-owner');assert.deepEqual(read(),claimed);
 await assert.rejects(()=>client.admitOperationalRecovery('profile',entry,target));assert.deepEqual(read(),claimed);
 const next=await client.admitOperationalRecovery('profile',released,target);assert.equal(next.claimed_revision,receipt.claimed_revision+1);assert.deepEqual(next.budget,receipt.budget);
 await assert.rejects(()=>client.request('operational_recovery_release',{task_id:'recover',binding}));assert.equal((await client.getTaskState('recover')).status,'Suspended');
 const nextRecord=read();await client.releaseOperationalRecovery(next);assert.deepEqual(read(),nextRecord);
 await client.stop(1500);client=make();assert.equal((await client.start()).state,'ready');const offered=(await client.listOperationalRecovery('profile')).entries;assert.equal(offered.length,1);assert.equal(offered[0].active_owner,false);assert.equal(offered[0].revision,nextRecord.revision);assert.deepEqual(offered[0].budget,entry.budget);assert.deepEqual(read(),nextRecord);
 const report={passed:true,realSdkRustSqlite:true,independentPythonReadback:true,actualProcessRestart:true,nonzeroPlanningBudgetPreserved:true,ownerReleasedWithoutCancellingRecord:true,checkpointRevisionAndPayloadUnchangedByRelease:true,localOwnerMetadataRetired:true,releasedDestinationReusable:true,staleCatalogCannotReadmit:true,newExplicitClaimPreservesBudget:true,oldBindingCannotReleaseNewOwner:true,recoverableAfterRestart:true,modelInference:false,browserExecution:false,actualProductHost:false,renderedUi:false,acceptance:'not-attested',candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex')};
 console.log(JSON.stringify(report));
}finally{await client?.stop(1500);fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});

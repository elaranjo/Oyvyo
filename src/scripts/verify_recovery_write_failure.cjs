/* Real SDK/native/SQLite transaction rejection and same-process reentry.
 * Public pages/goal assessments are fixtures. No model inference/browser. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-write-')),file=path.join(root,'profiles/profile/agent-operational.sqlite3');let client;
const storage={kind:'normal',profile_id:'profile'},target={profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'};
const sql=statement=>execFileSync('python3',['-c','import sqlite3,sys\nc=sqlite3.connect(sys.argv[1]);c.executescript(sys.argv[2]);c.close()',file,statement]);
const read=()=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,hashlib,sys\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select revision,payload,checksum,previous_payload,previous_checksum from checkpoints where task_id=?',('recover',)).fetchone()\nassert hashlib.sha256(r[1].encode()).hexdigest()==r[2]\nif r[3] is not None: assert hashlib.sha256(r[3].encode()).hexdigest()==r[4]\nprint(json.dumps({'revision':r[0],'payload':json.loads(r[1]),'sha256':r[2],'backup':r[3],'backupSha256':r[4]}))",file],{encoding:'utf8'}));
const open=async()=>{client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});assert.equal((await client.start()).state,'ready');};
const offered=async()=>(await client.listOperationalRecovery('profile')).entries.find(e=>e.task_id==='recover');
const reconcile=async entry=>{
 const handle=client.createOperationalRecoveryAttempt('profile',entry,target),receipt=await client.admitOperationalRecoveryAttempt(handle);
 const observed=await client.observeRecoveredTask('recover','fresh-window',{profileId:'profile',tabId:'fresh-tab',generation:receipt.observation_floor+1,url:'https://example.test/current',title:'Public',pageText:'The requested result remains pending',fields:[],nodes:[]});
 const goal=await client.assessRecoveredTaskGoal('fresh-window',{taskId:'recover',objectiveRevision:entry.objective_revision,generation:observed.generation,observationFingerprint:observed.observationFingerprint,completed:false,status:'pending',assessor:'local_reasoning',evidence:[{generation:observed.generation,source:'page_observation',fingerprint:observed.observationFingerprint}],quote:null,explanation:'Declared independent public assessment fixture',nextRequirement:{kind:'observation',missing_delivery:'Current public confirmation',next_step:'Inspect independent evidence'}});
 return{handle,goal};
};
const finalize=goal=>client.finalizeOperationalRecovery('recover','fresh-window',goal,null,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
(async()=>{try{
 fs.mkdirSync(path.dirname(file),{recursive:true});await open();await client.startTask('recover','Inspect public confirmation',false,'profile','old-tab','direct_local_action',40,[],undefined,'old-window',storage);
 await client.observeTask('recover',{profileId:'profile',tabId:'old-tab',generation:5,url:'https://example.test/',title:'Public',pageText:'Public confirmation pending',fields:[],nodes:[]});
 await client.writeTaskCheckpoint('recover',storage,text=>({text,needs_user_input:false}),{isCurrent:()=>true});await client.stop(1500);await open();
 const processId=client.child.pid,entry=await offered(),first=await reconcile(entry),before=read();
 sql("CREATE TRIGGER fixture_abort BEFORE UPDATE ON checkpoints BEGIN SELECT RAISE(ABORT,'fixture write failure'); END;");
 await assert.rejects(finalize(first.goal));assert.equal((await client.getTaskState('recover')).status,'Suspended');assert.deepEqual(read(),before);
 const retired=await client.abandonOperationalRecoveryAttempt(first.handle);assert.equal(retired.stage,'admitted');assert.deepEqual(read(),before);assert.equal((await offered()).active_owner,false);assert.equal(await client.getTaskState('recover'),null);
 sql('DROP TRIGGER fixture_abort');
 const next=await reconcile(await offered());assert.equal(client.child.pid,processId);await assert.rejects(client.abandonOperationalRecoveryAttempt(first.handle));assert.equal((await client.getTaskState('recover')).status,'Suspended');
 const result=await finalize(next.goal);assert.equal(result.state.status,'Planning');const committed=read();assert.equal(committed.revision,before.revision+2);assert.deepEqual(committed.payload.state.budget,before.payload.state.budget);
 assert.equal((await client.abandonOperationalRecoveryAttempt(next.handle)).stage,'finalized');assert.deepEqual(read(),committed);
 await client.stop(1500);await open();const after=await offered();assert.equal(after.active_owner,false);assert.deepEqual(after.budget,committed.payload.state.budget);
 console.log(JSON.stringify({passed:true,candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),actualSqliteUpdateAbort:true,originalClaimAndBackupUnchanged:true,independentPythonReadback:true,originalAttemptRetiresSuspendedOwner:true,sameProcessExplicitReentry:true,oldHandleCannotRetireNewOwner:true,subsequentFinalizationAndRestart:true,budgetUnchanged:true,originalUsedBudget:{action:entry.budget.action_used,planning:entry.budget.planning_used},modelInference:false,browserExecution:false,fixtures:['public pages','goal assessments','SQLite trigger rejecting one finalization']}));
}finally{if(client)await client.stop(1500);fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error.stack);process.exitCode=1;});

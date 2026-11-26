/* Real SDK/native/SQLite admission transaction rejection, native attempt identity and same-source reentry.
 * Public pages/goal assessments are fixtures. No model inference/browser. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-write-')),file=path.join(root,'profiles/profile/agent-operational.sqlite3');let client;const admissions=[];
const storage={kind:'normal',profile_id:'profile'},target={profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'};
const sql=statement=>execFileSync('python3',['-c','import sqlite3,sys\nc=sqlite3.connect(sys.argv[1]);c.executescript(sys.argv[2]);c.close()',file,statement]);
const read=()=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,hashlib,sys\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select revision,payload,checksum,previous_payload,previous_checksum from checkpoints where task_id=?',('recover',)).fetchone()\nassert hashlib.sha256(r[1].encode()).hexdigest()==r[2]\nif r[3] is not None: assert hashlib.sha256(r[3].encode()).hexdigest()==r[4]\nprint(json.dumps({'revision':r[0],'payload':json.loads(r[1]),'sha256':r[2],'backup':r[3],'backupSha256':r[4]}))",file],{encoding:'utf8'}));
const open=async()=>{client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});assert.equal((await client.start()).state,'ready');const send=client.request.bind(client);client.request=async(type,payload,...args)=>{if(type==='agent_recovery_admit')admissions.push(structuredClone(payload.admission));return send(type,payload,...args);};};
const offered=async()=>(await client.listOperationalRecovery('profile')).entries.find(e=>e.task_id==='recover');
const reconcile=async entry=>{
 const handle=client.createOperationalRecoveryAttempt('profile',entry,target),receipt=await client.admitOperationalRecoveryAttempt(handle);
 const observed=await client.observeRecoveredTask('recover','fresh-window',{profileId:'profile',tabId:'fresh-tab',generation:receipt.observation_floor+1,url:'https://example.test/current',title:'Public',pageText:'The requested result remains pending',fields:[],nodes:[]});
 const goal=await client.assessRecoveredTaskGoal('fresh-window',{taskId:'recover',objectiveRevision:entry.objective_revision,generation:observed.generation,observationFingerprint:observed.observationFingerprint,completed:false,status:'pending',assessor:'local_reasoning',evidence:[{generation:observed.generation,source:'page_observation',fingerprint:observed.observationFingerprint}],quote:null,explanation:'Declared independent public assessment fixture',nextRequirement:{kind:'observation',missing_delivery:'Current public confirmation',next_step:'Inspect independent evidence'}});
 return{handle,goal};
};
const finalize=goal=>client.finalizeOperationalRecovery('recover','fresh-window',goal,null,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
// Direct native transport tests the native identity comparison in addition to
// the SDK's handle guard. It is private harness code, not a renderer endpoint.
const rawRetire=source=>new Promise((resolve,reject)=>{
 const child=client.child,id=`identity-${crypto.randomUUID()}`;let buffer='';
 const finish=(error,reply)=>{clearTimeout(timer);child.stdout.off('data',receive);error?reject(error):resolve(reply);};
 const receive=chunk=>{buffer+=chunk.toString();let n;while((n=buffer.indexOf('\n'))>=0){const e=JSON.parse(buffer.slice(0,n));buffer=buffer.slice(n+1);if(e.request_id===id){finish(null,e.response);return;}}};
 const timer=setTimeout(()=>finish(new Error('Native identity response missing')),5000);child.stdout.on('data',receive);child.stdin.write(JSON.stringify({protocol_version:2,request_id:id,type:'operational_recovery_abandon',payload:{task_id:'recover',admission:source}})+'\n');
});
(async()=>{try{
 fs.mkdirSync(path.dirname(file),{recursive:true});await open();await client.startTask('recover','Inspect public confirmation',false,'profile','old-tab','direct_local_action',40,[],undefined,'old-window',storage);
 await client.observeTask('recover',{profileId:'profile',tabId:'old-tab',generation:5,url:'https://example.test/',title:'Public',pageText:'Public confirmation pending',fields:[],nodes:[]});
 await client.writeTaskCheckpoint('recover',storage,text=>({text,needs_user_input:false}),{isCurrent:()=>true});await client.stop(1500);await open();
 const processId=client.child.pid,entry=await offered(),before=read();
 const first=client.createOperationalRecoveryAttempt('profile',entry,target);
 sql("CREATE TRIGGER fixture_claim_abort BEFORE UPDATE ON checkpoints BEGIN SELECT RAISE(ABORT,'fixture claim failure'); END;");
 await assert.rejects(client.admitOperationalRecoveryAttempt(first));const originalSource=admissions.at(-1);assert.equal(originalSource.attempt_id,first.token);
 assert.equal(await client.getTaskState('recover'),null);assert.deepEqual(read(),before);
 assert.equal((await client.abandonOperationalRecoveryAttempt(first)).stage,'not_admitted');assert.deepEqual(read(),before);
 sql('DROP TRIGGER fixture_claim_abort');
 const next=await reconcile(await offered());assert.equal(client.child.pid,processId);assert.notEqual(admissions.at(-1).attempt_id,originalSource.attempt_id);
 await assert.rejects(client.abandonOperationalRecoveryAttempt(first));
 const rawOld=await rawRetire(originalSource);assert.equal(rawOld.type,'agent_rejected');assert.equal(rawOld.payload.code,'recovery_abandonment_rejected');assert.equal((await client.getTaskState('recover')).status,'Suspended');
 assert.equal((await offered()).active_owner,true);const result=await finalize(next.goal);assert.equal(result.state.status,'Planning');const committed=read();assert.equal(committed.revision,before.revision+2);assert.deepEqual(committed.payload.state.budget,before.payload.state.budget);
 assert.equal((await client.abandonOperationalRecoveryAttempt(next.handle)).stage,'finalized');assert.deepEqual(read(),committed);
 assert.ok(!JSON.stringify(committed).includes(originalSource.attempt_id)&&!JSON.stringify(committed).includes(next.handle.token));
 await client.stop(1500);await open();const after=await offered();assert.equal(after.active_owner,false);assert.deepEqual(after.budget,committed.payload.state.budget);
 console.log(JSON.stringify({passed:true,candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),actualAdmissionSqliteAbort:true,nativeOldAttemptRejectedAtSameDurableSource:true,attemptIdentityAbsentFromJournal:true,originalClaimAndBackupUnchanged:true,independentPythonReadback:true,originalAttemptReconcilesNoLiveOwner:true,sameProcessExplicitReentry:true,oldHandleCannotRetireNewOwner:true,subsequentFinalizationAndRestart:true,budgetUnchanged:true,originalUsedBudget:{action:entry.budget.action_used,planning:entry.budget.planning_used},modelInference:false,browserExecution:false,fixtures:['public pages','goal assessments','SQLite trigger rejecting one admission']}));
}finally{if(client)await client.stop(1500);fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error.stack);process.exitCode=1;});

/* Native SDK/storage release proof. Explicit task routes and SQL-seeded L2
 * records are fixtures; no browser/model or installed-runtime claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-storage-release-'));
for(const id of ['profile','other'])fs.mkdirSync(path.join(root,'profiles',id),{recursive:true});
const normal={kind:'normal',profile_id:'profile'},privateMode={kind:'private',profile_id:'profile',partition:'private:released-session'},otherPrivate={...privateMode,partition:'private:other-session'};
const make=()=>new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});let client=make();
const start=(id,profile,mode)=>client.startTask(id,'Inspect public results',false,profile,id,'direct_local_action',40,[],undefined,undefined,mode);
const write=(id,mode)=>client.writeTaskCheckpoint(id,mode,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
const python=code=>JSON.parse(execFileSync('python3',['-c',code,path.join(root,'state/browser-state.sqlite3'),path.join(root,'profiles/profile/agent-operational.sqlite3')],{encoding:'utf8'}));
(async()=>{try{
 assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('profile.operational-release.v1'));
 await start('normal','profile',normal);await write('normal',normal);
 await start('private','profile',privateMode);await write('private',privateMode);
 await start('surviving-private','profile',otherPrivate);await start('legacy','profile');await start('foreign','other');
 await client.writeProfileStore('profile','session',1,{fixture:true});await client.writeProfileStore('other','session',1,{preserved:true});
 python("import sqlite3,json,sys\nc=sqlite3.connect(sys.argv[1])\nfor p in ['profile','other','legacy']:\n c.execute('insert into session_checkpoints(profile_id,session_id,url,title,summary) values (?,?,?,?,?)',(p,'fixture','https://example.test','public','summary'))\nc.commit()\nprint('true')");
 await client.releaseOperationalStorage(privateMode);await client.releaseOperationalStorage(privateMode);
 assert.equal((await client.request('agent_get_state',{task_id:'private'})).type,'agent_state_not_found');
 assert.equal((await client.request('agent_get_state',{task_id:'surviving-private'})).type,'agent_state');
 await assert.rejects(()=>start('late-private','profile',privateMode));await assert.rejects(()=>start('private','profile',normal));
 assert.ok(client.hasKnownTaskScope('normal',{profileId:'profile',tabId:'normal'}));
 await client.releaseOperationalStorage(normal);await client.releaseOperationalStorage(normal);
 for(const id of ['normal','surviving-private','legacy'])assert.equal((await client.request('agent_get_state',{task_id:id})).type,'agent_state_not_found');
 assert.equal((await client.request('agent_get_state',{task_id:'foreign'})).type,'agent_state');
 assert.ok(!client.hasKnownTaskScope('normal',{profileId:'profile',tabId:'normal'}));
 await assert.rejects(()=>client.writeProfileStore('profile','session',1,{}));
 const state=python("import sqlite3,json,sys\nc=sqlite3.connect(sys.argv[1]);j=sqlite3.connect(sys.argv[2])\nprint(json.dumps({'retired':[r[0] for r in c.execute('select profile_id from retired_agent_profiles')],'l2Profiles':[r[0] for r in c.execute('select profile_id from session_checkpoints order by profile_id')],'profileRows':[r[0] for r in c.execute('select profile_id from session_snapshots')],'journalDeleted':j.execute('select deleted from scope').fetchone()[0],'journalRows':j.execute('select count(*) from checkpoints').fetchone()[0]}))");
 assert.deepEqual(state,{retired:['profile'],l2Profiles:['legacy','other'],profileRows:['other'],journalDeleted:1,journalRows:0});
 await client.stop(1500);client=make();assert.equal((await client.start()).state,'ready');
 await assert.rejects(()=>start('after-restart','profile'));await client.releaseOperationalStorage(normal);
 assert.equal((await client.readProfileStore('other','session')).data.preserved,true);
 await client.releaseOperationalStorage({kind:'normal',profile_id:'never-created'});assert.ok(!fs.existsSync(path.join(root,'profiles/never-created')));
 const report={passed:true,realSdkRustSqlite:true,independentPythonReadback:true,exactPrivatePartition:true,releasedTaskIdNotReusable:true,profileRemovesNormalPrivateAndLegacyTasks:true,otherProfileAndUnattributedLegacyRowsPreserved:true,normalJournalTombstoned:true,persistentProfileRevocationSurvivesRestart:true,idempotentCleanup:true,missingProfileNeverRecreated:true,modelInference:false,browserExecution:false,l2RowsAreSqlSeededFixture:true,fullLifecycleAcceptance:false,acceptance:'not-attested',candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex')};
 if(process.env.OYVYO_STORAGE_RELEASE_REPORT)fs.writeFileSync(process.env.OYVYO_STORAGE_RELEASE_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await client.stop(1500);fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});

/* Real Rust/SQLite restart and current compiled runtime. Browser/model methods
 * are fail-on-call fixtures: this proves refusal, not product UI or re-entry. */
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client'),{runBrowserTask}=require('../../dist/core/browser_task_runtime');
const binary=process.env.OYVYO_SIDECAR_PATH,out=process.env.OYVYO_RECOVERY_INPUT_REPORT_DIR;assert.ok(binary&&fs.existsSync(binary)&&out);fs.mkdirSync(out,{recursive:true});
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-input-'));app.setPath('userData',root);let client;
const report={schemaVersion:1,scriptSha256:sha(__filename),sourceSha256:{'src/core/browser_task_runtime.ts':sha('src/core/browser_task_runtime.ts')},compiledSha256:{'dist/core/browser_task_runtime.js':sha('dist/core/browser_task_runtime.js')},binarySha256:sha(binary),acceptance:'not-attested',realRustSqliteRestart:true,browserModelFailOnCallFixtures:true};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const file=path.join(root,'profiles/profile/agent-operational.sqlite3');
const read=()=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select revision,payload,checksum,previous_payload,previous_checksum from checkpoints where task_id=?',('recover',)).fetchone()\nprint(json.dumps(r))",file],{encoding:'utf8'}));
const open=async()=>{client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});assert.equal((await client.start()).state,'ready');};
(async()=>{try{
 await app.whenReady();fs.mkdirSync(path.dirname(file),{recursive:true});await open();
 const storage={kind:'normal',profile_id:'profile'};
 await client.startTask('recover','Inspect the public receipt',false,'profile','old-tab','direct_local_action',40,[],undefined,'old-window',storage);
 await client.writeTaskCheckpoint('recover',storage,text=>({text,needs_user_input:true}),{isCurrent:()=>true});
 await client.stop(1500);await open();
 const entry=(await client.listOperationalRecovery('profile')).entries.find(x=>x.task_id==='recover');assert.ok(entry?.needs_user_input&&!entry.active_owner);
 const before=read(),calls=[],request=client.request.bind(client);client.request=async(type,...args)=>{calls.push(type);return request(type,...args);};
 let browserReads=0,modelCalls=0,actions=0;
 const failRead=async()=>{browserReads++;throw new Error('Unexpected browser observation');};
 const result=await runBrowserTask({instruction:'Continue',browserScope:{profileId:'profile',tabId:'fresh-tab',windowId:'fresh-window'},taskStorage:storage,operationalCheckpoints:{isCurrent:()=>true},
  recoverOperational:{entry,signal:new AbortController().signal,isCurrent:()=>true,onBound:()=>assert.fail('Must not bind')},sidecar:client,
  reasoning:{provider:'embedded',chat:async()=>{modelCalls++;throw new Error('Unexpected model call');}},
  deps:{browserManager:{evaluate:failRead,evaluateAgent:failRead,getCurrentProfileId:()=> 'profile',getCurrentTabId:()=> 'fresh-tab'},actionAgent:{execute:async()=>{actions++;assert.fail('Unexpected dispatch');}},log:()=>{}}});
 assert.equal(result.success,false);assert.equal(result.suspended,true);assert.equal(result.taskId,'recover');assert.match(result.reply,/informações removidas/);
 assert.deepEqual(calls,[]);assert.equal(browserReads,0);assert.equal(modelCalls,0);assert.equal(actions,0);assert.deepEqual(read(),before);
 assert.equal(await client.getTaskState('recover'),null);assert.equal((await client.listOperationalRecovery('profile')).entries[0].active_owner,false);
 report.passed=true;report.proof={runtimeRpcCalls:0,browserReads,modelCalls,actions,journalIncludingBackupUnchanged:true,noLiveOwner:true,budgetUnchanged:true};
}catch(error){report.passed=false;report.failure=String(error.message);process.exitCode=1;}finally{await client?.stop(1500).catch(()=>{});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));fs.rmSync(root,{recursive:true,force:true});app.exit(process.exitCode||0);}})();

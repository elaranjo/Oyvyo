/* Real host registry -> real SDK/Rust checkpoint writer -> independent SQLite
 * readback. Physical ownership is a fixture; no browser action, automatic hook,
 * universal secret detection, restored task or complete lifecycle acceptance. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {EventEmitter}=require('node:events'),{execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {AgentPrivateInputs}=require('../../dist/security/agent_private_input');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-live-minimizer-')),profile='profile',task='live-minimizer';
const database=path.join(root,'profiles',profile,'agent-operational.sqlite3');fs.mkdirSync(path.dirname(database),{recursive:true,mode:0o700});
const context={taskId:task,profileId:profile,tabId:'tab'},normal={kind:'normal',profile_id:profile};
const physical=new EventEmitter();let destroyed=false;physical.isDestroyed=()=>destroyed;
const inputs=new AgentPrivateInputs({...context,url:'https://example.test'});
inputs.watchDestruction(physical,()=>inputs.revoke());inputs.bindTask(task);
const first='LIVE_MINIMIZER_PRIVATE_VALUE_123456',second='LATER_GUIDANCE_PRIVATE_VALUE_123456';
const goal=inputs.prepare(`Inspect password="${first}"`);
const minimize=inputs.checkpointMinimizer(context);
inputs.prepare(`token="${second}"`);
const client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});
const read=(id=task)=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select payload,checksum,revision from checkpoints where task_id=?',(sys.argv[2],)).fetchone()\nprint(json.dumps({'payload':json.loads(r[0]),'sha256':hashlib.sha256(r[0].encode()).hexdigest(),'checksum':r[1],'revision':r[2]}))",database,id],{encoding:'utf8'}));
(async()=>{try{
 assert.equal((await client.start()).state,'ready');
 await client.startTask(task,goal.instruction,false,profile,context.tabId,'direct_local_action',40,[],undefined,undefined,normal);
 // Synthetic reflection exercises sanitization of a native source containing a
 // known value; no provider, page or browser receives these test sentinels.
 await client.setTaskStrategy(task,`Use ${first} and ${second} after inspecting public evidence`);
 const receipt=await client.writeTaskCheckpoint(task,normal,minimize,{isCurrent:()=>!physical.isDestroyed()});
 const data=read(),encoded=JSON.stringify(data);
 assert.equal(data.revision,1);assert.equal(data.sha256,receipt.record_sha256);assert.equal(data.checksum,data.sha256);
 for(const secret of [first,second,'[private-input:'])assert.ok(!encoded.toLowerCase().includes(secret.toLowerCase()));
 assert.equal(data.payload.state.objective.needs_user_input,true);assert.equal(data.payload.state.strategy.needs_user_input,true);
 const urlTask='url-checkpoint',url='https://example.test/?token=%5Bredacted%5D',urlScope={taskId:urlTask,profileId:profile,tabId:'url-tab'};
 const urlInputs=new AgentPrivateInputs({...urlScope,url:'https://example.test'});urlInputs.bindTask(urlTask);
 try {
  await client.startTask(urlTask,url,false,profile,urlScope.tabId,'direct_local_action',40,[],undefined,undefined,normal);
  await client.writeTaskCheckpoint(urlTask,normal,urlInputs.checkpointMinimizer(urlScope),{isCurrent:()=>true});
  assert.equal(read(urlTask).payload.state.objective.needs_user_input,true);
 } finally {urlInputs.clear();}
 const before=read();const request=client.request.bind(client);let commits=0;
 client.request=async(type,payload,...rest)=>{if(type==='agent_checkpoint'&&payload.checkpoint.phase==='commit')commits++;const response=await request(type,payload,...rest);if(type==='agent_checkpoint'&&payload.checkpoint.phase==='prepare')inputs.revoke();return response;};
 await assert.rejects(()=>client.writeTaskCheckpoint(task,normal,minimize,{isCurrent:()=>true}));
 assert.equal(commits,0);assert.deepEqual(read(),before);
 const report={passed:true,realHostPrivateRegistry:true,liveLaterGuidanceMinimized:true,realSdkRustSqlite:true,independentPythonReadback:true,knownValuesAndReferencesAbsentFromPayload:true,missingInputExplicit:true,encodedRedactionKeepsMissingInput:true,exactDigestMatchesDisk:true,registryRevokedAfterPrepareVetoesCommit:true,physicalOwnershipFixture:true,
  automaticRuntimeHooks:false,durableDispatchReservation:false,taskRestore:false,browserExecution:false,modelInference:false,fullLifecycleAcceptance:false,
  candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),acceptance:'not-attested'};
 if(process.env.OYVYO_LIVE_MINIMIZER_REPORT)fs.writeFileSync(process.env.OYVYO_LIVE_MINIMIZER_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{destroyed=true;physical.emit('destroyed');inputs.clear();await client.stop(1500);fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});

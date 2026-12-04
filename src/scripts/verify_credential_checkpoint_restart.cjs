/* Real SDK, automatic capture, Rust and SQLite; synthetic loopback provider.
 * The runtime's decision to invoke pause is tested separately; no product UI. */
require('ts-node/register/transpile-only');
const {RustSidecarClient}=require('../core/rust_sidecar_client');
const {automaticOperationalCapture}=require('../core/automatic_operational_capture');
const {AgentPrivateInputs}=require('../security/agent_private_input');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const binary=process.env.OYVYO_SIDECAR_PATH, output=process.env.OYVYO_CREDENTIAL_CHECKPOINT_REPORT;
assert(binary&&path.isAbsolute(binary)&&fs.existsSync(binary)&&output&&!fs.existsSync(output));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-credential-checkpoint-'));
let client,response,arrived,requests=0;const ready=new Promise(resolve=>{arrived=resolve});
const server=http.createServer((req,res)=>{req.resume();req.on('end',()=>{requests++;response=res;arrived();});});
const scope={profileId:'profile',tabId:'tab'},storage={kind:'normal',profile_id:'profile'};
const deadline=async promise=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('fixture timeout')),12000);})]);}finally{clearTimeout(timer);}};
(async()=>{try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const endpoint=`http://127.0.0.1:${server.address().port}`;
 client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:root,OYVYO_OLLAMA_API_KEY:'SYNTHETIC_KEY',OYVYO_OLLAMA_CREDENTIAL_ORIGIN:endpoint}});
 assert.equal((await client.start()).state,'ready');
 fs.mkdirSync(path.join(root,'profiles/profile'),{recursive:true});
 await client.startTask('fixture','Inspect public results',false,'profile','tab','direct_local_action',40,[],undefined,'window',storage);
 const inputs=new AgentPrivateInputs(scope),capture=automaticOperationalCapture(client,{storage,inputs,scope:()=>({taskId:'fixture',...scope}),isCurrent:()=>true,isCancelled:()=>false});
 await capture.activate();
 await capture.sidecar.observeTask('fixture',{...scope,generation:1,url:'https://synthetic.invalid/',title:'Fixture',pageText:'Public result pending',fields:[],nodes:[]});
 const pending=client.planWithProvider('ollama','fixture',[{role:'user',content:'Synthetic prompt'}],{endpoint}).then(()=> 'resolved',error=>error.name);
 await deadline(ready);client.suspendProviderRequests();assert.equal(await deadline(pending),'ProviderCredentialsChangedError');
 const paused=await capture.sidecar.pauseTask('fixture','Provider credentials changed; explicit reconciliation required',true);assert.equal(paused.status,'Suspended');
 capture.close();inputs.clear();assert.equal((await client.restartWithEnvironment({OYVYO_OLLAMA_API_KEY:undefined})).state,'ready');client.resumeProviderRequests();
 const entries=(await client.listOperationalRecovery('profile')).entries;const entry=entries.find(row=>row.task_id==='fixture');
 assert.ok(entry&&!entry.active_owner);assert.equal(entry.disposition,'suspended');assert.equal(requests,1);
 const files=[__filename,'src/core/automatic_operational_capture.ts','src/core/rust_sidecar_client.ts','src/core/browser_task_runtime.ts',binary];
 const report={passed:true,scope:'SDK/capture/Rust/SQLite with loopback provider; runtime invokes pause in a separate unit test; no Electron UI or actual recovery execution',providerRequestCancelled:true,suspendedCheckpointAvailableAfterRestart:true,activeOwner:false,syntheticOnly:true,sha256:Object.fromEntries(files.map(file=>[path.relative(process.cwd(),file),crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]))};
 fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report));
}catch(error){console.error(error);process.exitCode=1;}finally{await client?.stop().catch(()=>{});response?.destroy();server.closeAllConnections();if(server.listening)await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});}})();

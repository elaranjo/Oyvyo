/* Actual cold Qwen/ShowUI startup, SDK/native/model manager. Process polling
 * observes direct child creation before abort; no reply barrier or fake model. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');const {EmbeddedModels}=require('../../dist/ai/embedded_models');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));assert.ok(['darwin','linux'].includes(process.platform));
const output=path.resolve(process.env.OYVYO_LOAD_CANCEL_REPORT_DIR||'docs/evidence/complete-agent-architecture/local-model-load-cancellation');fs.mkdirSync(output,{recursive:true});assert.ok(!fs.existsSync(path.join(output,'frozen-before-run.json')),'Use a fresh report directory');
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const report={schemaVersion:1,createdAt:new Date().toISOString(),acceptance:'not-attested',scriptSha256:hash(__filename),candidateSha256:hash(binary),sdkSha256:hash('dist/core/rust_sidecar_client.js'),embeddedSha256:hash('dist/ai/embedded_models.js'),actualColdWorkers:true,noReplyBarriersOrFakeModels:true,noBrowserUiOrQualityClaim:true,
 criteria:{observeBornWorkerBeforeAbort:true,loadStillInFlightAtAbort:true,rejectLoad:true,workerAbsentBeforeCleanup:true,noReadinessAfterAbort:true,sameConnectionReloadAndInference:true,forcedInitializationRelease:true,shutdownWithoutCallerAbort:true,boundMs:5000,boundIsNotPerformanceBaseline:true},trials:[],emergencyCleanup:0};
fs.writeFileSync(path.join(output,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');const save=()=>fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-load-cancel-'));const client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});
const workers=new Map(),operations=[];let native,embedded;const request=client.request.bind(client);client.request=(...args)=>{operations.push(args[0]);return request(...args);};
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
function children(){const found=[];for(const line of execFileSync('ps',['-axo','pid=,ppid=,comm='],{encoding:'utf8'}).split('\n')){const m=line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);if(m&&Number(m[2])===native.pid&&path.basename(m[3])==='llama-server'){const pid=Number(m[1]);found.push(pid);if(!workers.has(pid))workers.set(pid,{pid,command:m[3],birth:execFileSync('ps',['-p',String(pid),'-o','lstart='],{encoding:'utf8'}).trim()});}}return found;}
async function bound(promise,ms,label){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(`${label} exceeded harness bound`)),ms);})]);}finally{clearTimeout(timer);}}
async function born(settled){const deadline=Date.now()+120000;while(Date.now()<deadline){assert.equal(settled(),false,'Load ended before worker birth observation');const found=children();if(found.length){assert.equal(found.length,1);return found[0];}await new Promise(r=>setTimeout(r,10));}throw new Error('No actual worker observed');}
const image=fs.readFileSync('crates/oyvyo-agent-sidecar/tests/fixtures/showui-red-action-button.png').toString('base64');
(async()=>{try{
 assert.equal((await client.start()).state,'ready');native=client.child;assert.ok(client.status.capabilities.includes('models.load-cancellation.v1'));
 await client.startTask('unrelated','Inspect public facts',false,'profile','tab');
 for(const model of ['qwen2.5-0.5b','showui-2b']){
  const row={model};report.trials.push(row);assert.deepEqual(children(),[]);const abort=new AbortController();let settled=false;
  const pending=client.loadModel(model,{signal:abort.signal}).then(()=>{settled=true;return 'loaded';},error=>{settled=true;return error.name;});
  const pid=await born(()=>settled);assert.equal(settled,false);row.workerBornWhileLoadInFlight=true;const at=Date.now();abort.abort();
  assert.equal(await bound(pending,5000,'Cold load cancellation'),'AbortError');row.cancelMs=Date.now()-at;assert.equal(alive(pid),false);row.workerAbsentBeforeCleanup=true;
  const readinessProbe=await(model==='qwen2.5-0.5b'?client.chatWithModel([{role:'user',content:'Public readiness probe'}]):client.analyzeWithVision(image,'Find the red action button','grounding')).then(()=>({output:true}),error=>({error:String(error.message)}));
  assert.ok(readinessProbe.error?.includes('not loaded'));row.noNativeReadinessAfterAbort=true;
  assert.equal(client.child,native);await client.loadModel(model);
  const output=model==='qwen2.5-0.5b'?await client.chatWithModel([{role:'user',content:'Return exactly {"ready":true}.'}],{format:'json',schema:{type:'object',properties:{ready:{type:'boolean',const:true}},required:['ready'],additionalProperties:false},max_tokens:32,temperature:0}):await client.analyzeWithVision(image,'Find the center of the red action button','grounding');
  assert.ok(output.trim());if(model==='qwen2.5-0.5b')assert.equal(JSON.parse(output).ready,true);children();row.sameConnectionReloadAndRealInference=true;
  assert.equal((await client.getTaskState('unrelated')).status,'Planning');row.unrelatedTaskPreserved=true;await client.unloadModel(model);save();
 }
 embedded=new EmbeddedModels({getSidecar:()=>client});let settled=false;const ready=embedded.ensureReady().then(value=>{settled=true;return value;});const pid=await born(()=>settled);const at=Date.now();
 await bound(embedded.unload(true),5000,'Force initialization release');assert.equal(await ready,false);assert.equal(embedded.isReady,false);assert.equal(alive(pid),false);
 report.forcedInitialization={workerBornWhileInitializing:true,readyFalse:true,workerAbsentBeforeCleanup:true,elapsedMs:Date.now()-at};embedded=null;
 let terminal=false;const pending=client.loadModel('qwen2.5-0.5b').then(()=>{terminal=true;return 'loaded';},()=>{terminal=true;return 'rejected';});const shutdownPid=await born(()=>terminal);
 await client.stop(5000);assert.equal(await pending,'rejected');assert.equal(native.exitCode,0);assert.equal(native.killed,false);assert.equal(alive(shutdownPid),false);
 report.shutdown={coldLoadObservedBeforeShutdown:true,noCallerAbort:true,gracefulExit0:true,workerAbsentBeforeCleanup:true};report.operations=operations;report.completed=true;report.passed=true;save();console.log(JSON.stringify(report));
}catch(error){report.passed=false;report.error=String(error.stack||error);save();console.error(error.message);process.exitCode=1;}
finally{await embedded?.unload(true).catch(()=>{});await client.stop(5000).catch(()=>{});for(const worker of workers.values())if(alive(worker.pid)){try{const birth=execFileSync('ps',['-p',String(worker.pid),'-o','lstart='],{encoding:'utf8'}).trim();const command=execFileSync('ps',['-p',String(worker.pid),'-o','comm='],{encoding:'utf8'}).trim();if(birth===worker.birth&&command===worker.command){process.kill(worker.pid,'SIGKILL');report.emergencyCleanup++;report.passed=false;}}catch{}}save();fs.rmSync(root,{recursive:true,force:true});}
})();

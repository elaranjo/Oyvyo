/* Adversarial local fixtures, raw model_load via SDK, sentinel runtime that
 * must never execute. Positive real Qwen/ShowUI is a separate regression. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary);assert.ok(['darwin','linux'].includes(process.platform));
const output=path.resolve(process.env.OYVYO_INTEGRITY_GATE_REPORT_DIR||'docs/evidence/complete-agent-architecture/native-model-integrity-gate');fs.mkdirSync(output,{recursive:true});assert.ok(!fs.existsSync(path.join(output,'frozen-before-run.json')),'Use a fresh report directory');
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const report={schemaVersion:1,createdAt:new Date().toISOString(),acceptance:'not-attested',scriptSha256:hash(__filename),candidateSha256:hash(binary),sdkSha256:hash('dist/core/rust_sidecar_client.js'),syntheticAdversarialArtifactsAndSentinelRuntime:true,realInferenceOnlyInCopiedArtifactLifecycle:true,criteria:['missing artifact/manifest rejected before runtime','matching catalog claim with same-size corrupted bytes rejected before runtime','symlink artifact rejected before runtime','copied real Qwen changed after load is rejected before inference, worker stopped and reload denied; original untouched'],trials:[]};
fs.writeFileSync(path.join(output,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');const save=()=>fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');
async function trial(kind){const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-load-gate-')),models=path.join(root,'models');fs.mkdirSync(models);const runtime=path.join(root,'sentinel-runtime');fs.writeFileSync(runtime,'#!/bin/sh\necho started > "$0.spawned"\nexit 1\n',{mode:0o700});
 const row={kind};report.trials.push(row);const artifact=path.join(models,'qwen2.5-0.5b-instruct-q4_k_m.gguf');
 if(kind!=='missing'){const target=kind==='symlink'?path.join(root,'external-owned-fixture.gguf'):artifact;const fd=fs.openSync(target,'w');fs.ftruncateSync(fd,491400032);fs.closeSync(fd);if(kind==='symlink')fs.symlinkSync(target,artifact);fs.writeFileSync(path.join(models,'qwen2.5-0.5b.verified.json'),JSON.stringify({modelSha256:'74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'}));}
 const client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:path.join(root,'data'),OYVYO_MODELS_DIR:models,OYVYO_LLAMA_SERVER:runtime}});
 try{assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('models.verified-load.v1'));const native=client.child;
 const outcome=await client.loadModel('qwen2.5-0.5b').then(()=>({loaded:true}),error=>({error:String(error.message)}));assert.ok(outcome.error?.includes('not verified'));assert.equal(fs.existsSync(runtime+'.spawned'),false);row.rejectedBeforeRuntime=true;row.noModelLoaded=true;
 await client.stop(5000);assert.equal(native.exitCode,0);assert.equal(native.killed,false);row.gracefulExit=true;save();
 }finally{await client.stop(5000).catch(()=>{});fs.rmSync(root,{recursive:true,force:true});}}
async function copiedLifecycle(){
 const originalDir=process.env.OYVYO_REAL_MODELS_DIR;assert.ok(originalDir,'Set OYVYO_REAL_MODELS_DIR for copied real artifact case');
 const name='qwen2.5-0.5b-instruct-q4_k_m.gguf',expected='74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db';
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-copied-integrity-')),models=path.join(root,'models');fs.mkdirSync(models);
 const source=path.join(originalDir,name),copy=path.join(models,name);fs.copyFileSync(source,copy,fs.constants.COPYFILE_FICLONE);
 const a=fs.statSync(source),b=fs.statSync(copy);assert.ok(a.dev!==b.dev||a.ino!==b.ino,'Never mutate a hardlink to the original');
 fs.copyFileSync(path.join(originalDir,'qwen2.5-0.5b.verified.json'),path.join(models,'qwen2.5-0.5b.verified.json'));
 const row={kind:'copied-real-qwen'};report.trials.push(row);
 const client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:path.join(root,'data'),OYVYO_MODELS_DIR:models}});
 try{assert.equal((await client.start()).state,'ready');const native=client.child;await client.loadModel('qwen2.5-0.5b');
 const ready=await client.chatWithModel([{role:'user',content:'Return exactly {"ready":true}.'}],{format:'json',schema:{type:'object',properties:{ready:{type:'boolean',const:true}},required:['ready'],additionalProperties:false},max_tokens:32,temperature:0});assert.equal(JSON.parse(ready).ready,true);row.realPinnedLoadAndInference=true;
 const pids=execFileSync('ps',['-axo','pid=,ppid=,comm='],{encoding:'utf8'}).split('\n').map(line=>line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(m=>m&&Number(m[2])===native.pid&&path.basename(m[3])==='llama-server').map(m=>Number(m[1]));assert.equal(pids.length,1);
 const fd=fs.openSync(copy,'r+');fs.writeSync(fd,Buffer.from([0]),0,1,0);fs.closeSync(fd);fs.utimesSync(copy,new Date(),new Date(Date.now()+2000));
 const refused=await client.chatWithModel([{role:'user',content:'Public request after copied file change'}]).then(()=>({output:true}),error=>({error:String(error.message)}));assert.ok(refused.error?.includes('artifacts changed'));row.changedBeforeInferenceRejected=true;
 let alive=true;try{process.kill(pids[0],0);}catch{alive=false;}assert.equal(alive,false);row.workerStoppedBeforeCleanup=true;
 const reload=await client.loadModel('qwen2.5-0.5b').then(()=>({loaded:true}),error=>({error:String(error.message)}));assert.ok(reload.error?.includes('not verified'));row.changedReloadRejected=true;
 const digest=crypto.createHash('sha256'),buffer=Buffer.alloc(1024*1024),input=fs.openSync(source,'r');try{for(;;){const count=fs.readSync(input,buffer,0,buffer.length,null);if(!count)break;digest.update(buffer.subarray(0,count));}}finally{fs.closeSync(input);}assert.equal(digest.digest('hex'),expected);row.originalPinnedShaPreserved=true;
 await client.stop(5000);assert.equal(native.exitCode,0);assert.equal(native.killed,false);row.gracefulExit=true;save();
 }finally{await client.stop(5000).catch(()=>{});fs.rmSync(root,{recursive:true,force:true});}
}
(async()=>{try{for(const kind of ['missing','forged','symlink'])await trial(kind);await copiedLifecycle();report.completed=true;report.passed=true;save();console.log(JSON.stringify(report));}catch(error){report.passed=false;report.error=String(error.stack||error);save();console.error(error.message);process.exitCode=1;}})();

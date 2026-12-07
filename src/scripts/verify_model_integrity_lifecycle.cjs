/* Real installed ShowUI bytes, production background SHA and cancel/shutdown.
 * No download, inference, model replacement or manifest rewrite is requested. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH,models=process.env.OYVYO_MODELS_DIR;assert.ok(binary&&models);
const output=path.resolve(process.env.OYVYO_VERIFY_REPORT_DIR||'.local/evidence/complete-agent-architecture/model-integrity-lifecycle');fs.mkdirSync(output,{recursive:true});assert.ok(!fs.existsSync(path.join(output,'frozen-before-run.json')),'Use a fresh report directory');
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const names=['showui-2b-q4_k_m.gguf','mmproj-Qwen2-VL-2B-Instruct-f16.gguf'];const manifest=path.join(models,'showui-2b.verified.json');
const before=Object.fromEntries(names.map(name=>{const stat=fs.statSync(path.join(models,name));return[name,{size:stat.size,mtimeMs:stat.mtimeMs}];}));
const report={schemaVersion:1,createdAt:new Date().toISOString(),acceptance:'not-attested',scriptSha256:hash(__filename),candidateSha256:hash(binary),sdkSha256:hash('dist/core/rust_sidecar_client.js'),actualInstalledShowUiHashing:true,noDownloadOrInference:true,noModelOrManifestMutationRequested:true,artifactMetadataBefore:before,manifestBeforeSha256:hash(manifest),criteria:{positiveProgressBeforeCancelOrShutdown:true,neverPublishInstalledAfterCancel:true,preserveManifestAndArtifactMetadata:true,gracefulShutdownWhileHashing:true,boundMs:5000,boundIsNotPerformanceBaseline:true},emergencyCleanup:0};
fs.writeFileSync(path.join(output,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');const save=()=>fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-verify-lifecycle-'));let client,native,shutdownUnconfirmed=false,stderrTail='';const operations=[];
async function start(){const c=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});const request=c.request.bind(c);c.request=(...args)=>{operations.push(args[0]);return request(...args);};assert.equal((await c.start()).state,'ready');assert.ok(c.status.capabilities.includes('models.preparation-jobs.v1'));native=c.child;native.stderr.on('data',bytes=>{stderrTail=(stderrTail+bytes.toString()).slice(-1024);if(stderrTail.includes('Model preparation shutdown remains unconfirmed'))shutdownUnconfirmed=true;});return c;}
async function progress(){const until=Date.now()+10000;while(Date.now()<until){const status=await client.getModelDownloadStatus('showui-2b');assert.equal(status.status,'verifying','Hash must not finish before cancellation observation');if(status.received>0&&status.total>status.received)return{received:status.received,total:status.total,file:status.file};await new Promise(r=>setTimeout(r,2));}throw new Error('No real hashing progress observed');}
function unchanged(){assert.equal(hash(manifest),report.manifestBeforeSha256);for(const name of names){const stat=fs.statSync(path.join(models,name));assert.deepEqual({size:stat.size,mtimeMs:stat.mtimeMs},before[name]);}}
(async()=>{try{
 client=await start();report.cancelObserved=await progress();const at=Date.now();let state=await client.cancelModelDownload('showui-2b');const until=Date.now()+5000;
 while(state.status==='verifying'){assert.ok(Date.now()<until);await new Promise(r=>setTimeout(r,5));state=await client.getModelDownloadStatus('showui-2b');}
 assert.equal(state.status,'partial');report.cancel={elapsedMs:Date.now()-at,terminal:'partial',noInstalled:true};unchanged();await client.stop(5000);assert.equal(native.exitCode,0);assert.equal(native.killed,false);
 client=await start();report.shutdownObserved=await progress();await client.stop(5000);assert.equal(native.exitCode,0);assert.equal(native.killed,false);assert.equal(shutdownUnconfirmed,false);unchanged();
 assert.equal(operations.some(type=>['model_download_start','model_load','model_chat','vision_analyze'].includes(type)),false);
 report.shutdown={gracefulExit0:true,noForcedSignal:true,noUnconfirmedDrain:true};report.manifestAndArtifactMetadataPreserved=true;report.operations=operations;report.completed=true;report.passed=true;save();console.log(JSON.stringify(report));
}catch(error){report.passed=false;report.error=String(error.stack||error);save();console.error(error.message);process.exitCode=1;}
finally{if(client){await client.stop(5000).catch(()=>{});if(native?.killed){report.emergencyCleanup++;report.passed=false;}}save();fs.rmSync(root,{recursive:true,force:true});}})();

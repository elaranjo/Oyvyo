/* Actual installed Laya cooperative termination integration; native ORT error is proved separately by the explicit Rust test. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client'),{RustLayaDecisionClient}=require('../../dist/ai/rust_laya_client');
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
assert(process.env.OYVYO_LAYA_TERMINATION_DIR&&process.env.OYVYO_SIDECAR_PATH);const output=path.resolve(process.env.OYVYO_LAYA_TERMINATION_DIR);fs.mkdirSync(output,{recursive:true});assert(!fs.existsSync(path.join(output,'results.json')));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-laya-cancel-'));
const files=[__filename,process.env.OYVYO_SIDECAR_PATH,'src/core/rust_sidecar_client.ts','src/ai/rust_laya_client.ts','crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/laya_request.rs','dist/core/rust_sidecar_client.js','dist/ai/rust_laya_client.js'];
const report={schemaVersion:1,passed:false,actualInstalledLayaOnnx:true,actualSdkRust:true,syntheticPublicGolden:true,realStalledOnnxInjected:false,directOrtTerminationErrorObservedByThisSdkProbe:false,cooperativeTerminationCapability:false,acceptance:'not-attested',requests:[],checks:[],outboundProxyRequests:0,frozenSha256:Object.fromEntries(files.map(p=>[path.relative(process.cwd(),p),hash(p)]))};
const layaDir = process.env.OYVYO_LAYA_MODEL_DIR, onnxRuntime = process.env.OYVYO_ONNXRUNTIME;
assert(layaDir && onnxRuntime && process.env.OYVYO_MODELS_DIR && process.env.OYVYO_LLAMA_SERVER);
const pinned = [
 ['laya.onnx',3807291,'a874eb254b58b0fcb1e7ad56fbb188c29d64e08c9a46b689433e1f52c66dba1e'],
 ['laya.onnx.data',1685258240,'487746363a8da57bcadb4345352997d22a0fb90d70aa22c6856668d023242aba'],
 ['laya_config.json',369,'5049005dc6ae3ca5e82cc7d85c421357d5c543817300c8e8c5281ddbc69bb561'],
 ['tokenizer/tokenizer.json',3583228,'6c8aaa9a542084f2457eab775d4eeb51f92a70c0fd9de28d5edb0ddec3c08d30'],
 ['tokenizer/tokenizer_config.json',308,'50044de60daaa73df97d262e15a40d4faf0160e7d742df64b377877a1320dd12']
];
async function fileHash(file) { const digest=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))digest.update(chunk);return digest.digest('hex'); }
async function verifyInstalled() {
 const verified={};for(const [relative,bytes,sha256] of pinned){const file=path.join(layaDir,relative);assert.equal(fs.statSync(file).size,bytes);assert.equal(await fileHash(file),sha256);verified[relative]={bytes,sha256};}
 const manifest=JSON.parse(fs.readFileSync('build-resources/onnxruntime/oyvyo-runtime-manifest.json'));assert.equal(hash(onnxRuntime),manifest.binarySha256);return {artifacts:verified,onnxruntimeSha256:manifest.binarySha256};
}

const request={gate:'laya-cancel-known-golden',instructionLanguage:'en',state:{stage:'pre-execution',actionType:'click',targetName:'Continue',targetRole:'button'},questions:{status:{type:'choice',instructions:'Is the target element ready and unblocked for immediate interaction?',options:{ready:'Target element exists, is visible, and ready for action.',blocked:'Target element is obscured, disabled, loading, or not ready.'}},obstacle:{type:'choice',instructions:'Determine if there is a blocking overlay, cookie consent modal, or CAPTCHA.',options:{cookie:'Cookie consent, GDPR banner, or privacy terms popup blocking the page.',login:'Login or authentication modal blocking full view.',captcha:'CAPTCHA or bot verification prompt detected.',none:'No blocking overlays; page is clear for normal interaction.'}}}};
let client,proxy,native;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const bounded=async(promise,ms)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Fixture deadline exceeded')),ms);})]);}finally{clearTimeout(timer);}};
(async()=>{try{
 report.installedBefore=await verifyInstalled();proxy=http.createServer((_req,res)=>{report.outboundProxyRequests++;res.writeHead(403);res.end();});proxy.on('connect',(_req,socket)=>{report.outboundProxyRequests++;socket.destroy();});await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));const proxyUrl='http://127.0.0.1:'+proxy.address().port;
 client=new RustSidecarClient({executablePath:path.resolve(process.env.OYVYO_SIDECAR_PATH),env:{...process.env,OYVYO_USER_DATA_DIR:root,HTTP_PROXY:proxyUrl,HTTPS_PROXY:proxyUrl,ALL_PROXY:proxyUrl,NO_PROXY:'127.0.0.1,localhost',http_proxy:proxyUrl,https_proxy:proxyUrl,all_proxy:proxyUrl,no_proxy:'127.0.0.1,localhost'}});
 const original=client.request.bind(client);client.request=(type,payload,...rest)=>{report.requests.push({type,...(type==='cancel'?{targetRequestId:payload.target_request_id}:{})});return original(type,payload,...rest);};
 assert.equal((await client.start()).state,'ready');assert(client.status.capabilities.includes('laya.request-cancellation.v1'));assert(client.status.capabilities.includes('laya.cooperative-termination.v1'));report.cooperativeTerminationCapability=true;native=client.child;const laya=new RustLayaDecisionClient(()=>client);const ready=await laya.prepare();assert.equal(ready.success,true,ready.error);
 const first=await laya.decide(request);assert.equal(first.answers.status.choice,'ready');report.checks.push('actual-known-golden-before-cancel');
 const abort=new AbortController();let accepted=false;const pending=laya.decide({...request,signal:abort.signal}).then(()=>{accepted=true;throw new Error('Cancelled output was accepted');},error=>{assert.equal(error.name,'AbortError');});
 await pause(75);const started=Date.now();abort.abort(new DOMException('PUBLIC_FIXTURE_ABORT','AbortError'));await bounded(pending,2000);assert(!accepted);report.cancelReturnMs=Date.now()-started;
 assert.equal((await bounded(client.getLayaStatus(),2000)).state,'ready');assert.equal(client.child,native);
 report.checks.push('cancelled-wait-returns-without-late-answer','native-status-remains-usable');
 let fresh,busy=0;const until=Date.now()+20000;while(Date.now()<until){try{fresh=await laya.decide(request);break;}catch(error){if(!/Laya worker is busy/.test(error.message))throw error;busy++;await pause(25);}}
 assert(fresh);assert.equal(fresh.answers.status.choice,'ready');assert.equal(fresh.answers.obstacle.choice,'none');report.busyRefusals=busy;report.immediateReuseAfterWorkerReturn=busy===0;report.checks.push('same-resident-service-reused-after-worker-return');
 const duringShutdown=laya.decide({...request,signal:new AbortController().signal}).then(()=>{throw new Error('Shutdown output was accepted');},()=>{report.shutdownPendingRejected=true;});
 await pause(75);await client.stop(5000);await bounded(duringShutdown,2000);assert.equal(native.exitCode,0);assert.equal(native.signalCode,null);assert.equal(native.killed,false);assert.equal(client.child,null);report.normalShutdown=true;report.checks.push('shutdown-retires-active-caller-and-exits-normally');
 report.installedAfter=await verifyInstalled();assert.deepEqual(report.installedAfter,report.installedBefore);report.modelDownloadRequests=report.requests.filter(r=>['model_download_start','model_download'].includes(r.type)).length;assert.equal(report.modelDownloadRequests,0);assert.equal(report.outboundProxyRequests,0);report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{
 await client?.stop(5000).catch(()=>{});report.sidecarStopped=!client?.child;if(proxy)await new Promise(resolve=>proxy.close(resolve));fs.rmSync(root,{recursive:true,force:true});report.temporaryDataRemoved=!fs.existsSync(root);fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,checks:report.checks,error:report.error}));}
})();

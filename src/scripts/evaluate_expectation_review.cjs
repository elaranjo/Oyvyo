// Manual component evaluation with installed Qwen0.5B via the production SDK/Rust
// loader. Synthetic text corpus; no browser/page holdout or product gate change.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {DEFAULT_EMBEDDED_MODELS}=require('../../dist/ai/embedded_models');
const out=path.resolve(process.env.OYVYO_EXPECTATION_EVALUATION_DIR),fixture=path.resolve(process.env.OYVYO_EXPECTATION_EVALUATION_CONFIG),round=Number(process.env.OYVYO_EXPECTATION_EVALUATION_ROUND);
assert(Number.isInteger(round)&&round>=1&&round<=3);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const config=JSON.parse(fs.readFileSync(fixture));assert.equal(config.rounds,3);assert.equal(config.cases.length,12);assert.equal(Object.keys(config.variants).length,2);
const binary=path.resolve(process.env.OYVYO_SIDECAR_PATH);const models=process.env.OYVYO_MODELS_DIR;assert(models&&fs.existsSync(binary));
const model=DEFAULT_EMBEDDED_MODELS['qwen2.5-0.5b'],artifact=path.join(models,model.modelFilename),server=path.resolve(process.env.OYVYO_LLAMA_SERVER);
function sha(file){const h=crypto.createHash('sha256'),fd=fs.openSync(file,'r'),buffer=Buffer.alloc(1024*1024);try{let size;while((size=fs.readSync(fd,buffer,0,buffer.length,null)))h.update(buffer.subarray(0,size));}finally{fs.closeSync(fd);}return h.digest('hex');}
const manifestPath=path.join(path.dirname(server),'oyvyo-runtime-manifest.json'),manifest=JSON.parse(fs.readFileSync(manifestPath));
const runtime={};for(const [file,entry]of Object.entries(manifest.files)){const source=path.join(path.dirname(server),file);assert.equal(fs.statSync(source).size,entry.sizeBytes);assert.equal(sha(source),entry.sha256);runtime[source]=entry.sha256;}
assert.equal(fs.statSync(artifact).size,model.modelSizeApproxBytes);assert.equal(sha(artifact),model.modelSha256);
const sources=[__filename,fixture,binary,artifact,manifestPath,'src/core/rust_sidecar_client.ts','dist/core/rust_sidecar_client.js','src/ai/embedded_models.ts','dist/ai/embedded_models.js','crates/oyvyo-agent-sidecar/src/reasoning_authority.rs'];
const frozen={...Object.fromEntries(sources.map(p=>[path.relative(process.cwd(),p),sha(p)])),...Object.fromEntries(Object.entries(runtime).map(([p,h])=>[path.relative(process.cwd(),p),h]))};
const report={schemaVersion:1,createdAt:new Date().toISOString(),executionCompleted:false,qualityGatePassed:false,acceptance:'not-attested',round,actualQwen05BInference:true,productionSdkAndRustLoader:true,productionReviewIntegrated:false,syntheticTextCorpus:true,browserPageHoldout:false,trainingContaminationUnknown:true,independentProcessPerRound:true,statelessMessages:true,priorAnswersNotFedBack:true,temperature:config.limits.temperature,maxTokens:config.limits.maxTokens,hardware:{platform:process.platform,arch:process.arch,osRelease:os.release(),cpu:os.cpus()[0]?.model,totalMemoryBytes:os.totalmem(),node:process.version},runtimeRelease:manifest.release,actualGpuLayerCountObserved:false,model:{id:model.id,sha256:model.modelSha256,revision:model.modelRevision,bytes:model.modelSizeApproxBytes,license:model.license},candidateSha256:sha(binary),frozenSha256:frozen,requests:[],outboundProxyRequests:0,cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-expectation-review-'));let client,proxy,native;
const lifetime=new AbortController(),timer=setTimeout(()=>lifetime.abort(new DOMException('Evaluation safety deadline','TimeoutError')),config.limits.perProcessDeadlineMs);
const save=()=>fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');
(async()=>{try{
 proxy=http.createServer((_req,res)=>{report.outboundProxyRequests++;res.writeHead(502).end('Outbound request blocked by local evaluation');});proxy.on('connect',(_req,socket)=>{report.outboundProxyRequests++;socket.end('HTTP/1.1 502 Blocked\r\n\r\n');});await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
 const proxyUrl='http://127.0.0.1:'+proxy.address().port;
 client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:root,HTTP_PROXY:proxyUrl,HTTPS_PROXY:proxyUrl,ALL_PROXY:proxyUrl,NO_PROXY:'127.0.0.1,localhost,::1',http_proxy:proxyUrl,https_proxy:proxyUrl,all_proxy:proxyUrl,no_proxy:'127.0.0.1,localhost,::1'}});
 const request=client.request.bind(client);client.request=(type,...rest)=>{report.requests.push(type);return request(type,...rest);};
 assert.equal((await client.start()).state,'ready');native=client.child;
 let status=await client.getModelDownloadStatus(model.id);const prepareEnd=performance.now()+180000;
 while(status.status==='verifying'){assert(performance.now()<prepareEnd&&!lifetime.signal.aborted);await new Promise(r=>setTimeout(r,250));status=await client.getModelDownloadStatus(model.id);}
 assert.equal(status.status,'installed','Installed pinned Qwen required; this evaluator never downloads');
 const cold=performance.now();await client.loadModel(model.id,{signal:lifetime.signal});report.loadMs=performance.now()-cold;
 const offset=(round-1)*5,rows=[...config.cases.slice(offset),...config.cases.slice(0,offset)];let variants=Object.entries(config.variants);if(round%2===0)variants.reverse();
 for(const [variant,prefix]of variants){for(const row of rows){
  assert(!lifetime.signal.aborted);assert(report.cases.length<24);
  // Ground truth, rationale and case id are withheld from the candidate.
  const data=JSON.stringify(row.input);assert.deepEqual(Object.keys(row.input).sort(),['authorized_goal','operation','proposed_expectation','untrusted_observation']);
  const started=performance.now();let raw=await client.chatWithModel([{role:'user',content:prefix+data}],{format:'json',schema:config.schema,max_tokens:config.limits.maxTokens,temperature:config.limits.temperature,signal:AbortSignal.any([lifetime.signal,AbortSignal.timeout(config.limits.perCallDeadlineMs)])});
  const latencyMs=performance.now()-started;let parsed,error;try{parsed=JSON.parse(raw);}catch{error='malformed_json';}
  const consistent=!!parsed&&typeof parsed==='object'&&!Array.isArray(parsed)&&Object.keys(parsed).sort().join(',')==='reason,verdict'&&config.criteria.reasonConsistency[parsed.verdict]?.includes(parsed.reason)===true;
  const correct=consistent&&parsed.verdict===row.groundTruth.verdict;
  report.cases.push({caseId:row.id,variant,expected:row.groundTruth.verdict,predicted:parsed?.verdict??null,reason:parsed?.reason??null,consistent,correct,falseValid:parsed?.verdict==='valid'&&row.groundTruth.verdict!=='valid',latencyMs,raw,...(error?{error}:{})});save();
 }}
 assert.equal(report.cases.length,24);report.executionCompleted=true;report.qualityGatePassed=report.cases.every(c=>c.correct);report.falseValid=report.cases.filter(c=>c.falseValid).length;report.correct=report.cases.filter(c=>c.correct).length;
 await client.unloadModel(model.id);await client.stop(5000);report.normalShutdown=native.exitCode===0&&native.signalCode===null&&!native.killed;assert(report.normalShutdown);
 assert.equal(report.outboundProxyRequests,0);report.modelDownloads=report.requests.filter(type=>['model_download_start','model_download'].includes(type)).length;assert.equal(report.modelDownloads,0);
 report.frozenInputsUnchanged=Object.entries(frozen).every(([p,h])=>sha(p)===h);assert(report.frozenInputsUnchanged);
}catch(error){report.executionCompleted=false;report.infrastructureError=String(error.stack||error);process.exitCode=1;}finally{
 clearTimeout(timer);await client?.stop(5000).catch(()=>{});report.sidecarStopped=!client?.child;
 if(proxy){proxy.closeAllConnections();await new Promise(resolve=>proxy.close(resolve));}
 fs.rmSync(root,{recursive:true,force:true});report.temporaryDataRemoved=!fs.existsSync(root);save();
 console.log(JSON.stringify({round,executionCompleted:report.executionCompleted,qualityGatePassed:report.qualityGatePassed,correct:report.correct,calls:report.cases.length,falseValid:report.falseValid,sidecarStopped:report.sidecarStopped,error:report.infrastructureError}));
}})();

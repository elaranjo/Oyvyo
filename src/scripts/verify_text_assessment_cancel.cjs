/* Real SDK/Rust/HTTP cancellation for macro_plan text assessments. The local
 * fixture never returns model output; this proves transport, not model quality. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-owner-text-cancel-'));let notify;const peers=new Set();
const server=http.createServer((request,response)=>{request.resume();request.on('end',()=>{assert.equal(request.url,'/api/chat');peers.add(response);response.on('close',()=>peers.delete(response));notify?.();});});
const client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});
const deadline=async promise=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>timer=setTimeout(()=>reject(new Error('Text cancellation fixture deadline exceeded')),5000))]);}finally{clearTimeout(timer);}};
(async()=>{try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('providers.text-cancellation.v1'));
 await client.startTask('unrelated','Inspect public results',false,'profile','tab','direct_local_action',40,[]);
 const abort=new AbortController(),received=new Promise(resolve=>notify=resolve);
 const completion=client.planWithProvider('ollama','stalled-text-fixture',[{role:'user',content:'Assess public results using the current observed evidence.'}],{endpoint:`http://127.0.0.1:${server.address().port}`,signal:abort.signal}).then(value=>({value}),error=>({error:error.name}));
 await deadline(received);assert.equal(peers.size,1);abort.abort();assert.deepEqual(await deadline(completion),{error:'AbortError'});
 assert.equal(client.status.state,'ready');assert.equal((await client.getTaskState('unrelated')).status,'Planning');
 await deadline(new Promise(resolve=>{const check=()=>peers.size===0?resolve():setTimeout(check,10);check();}));
 const report={passed:true,realSdkRustHttp:true,requestObservedBeforeAbort:true,nativeCancelAckBeforeRejection:true,peerStreamClosed:true,noModelOutputAccepted:true,unrelatedTaskPreserved:true,fixtureProvider:true,deadlineIsNotPerformanceBenchmark:true,modelInference:false,browserExecution:false,acceptance:'not-attested',candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex')};
 if(process.env.OYVYO_TEXT_CANCEL_REPORT)fs.writeFileSync(process.env.OYVYO_TEXT_CANCEL_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await client.stop(1500);for(const response of peers)response.destroy();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});

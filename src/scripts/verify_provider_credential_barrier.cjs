/* Real TS SDK/Rust transport and loopback provider; all credentials and data are synthetic. */
require('ts-node/register/transpile-only');
const {RustSidecarClient}=require('../core/rust_sidecar_client');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const binary=process.env.OYVYO_SIDECAR_PATH,reportPath=process.env.OYVYO_CREDENTIAL_BARRIER_REPORT;
assert(binary&&path.isAbsolute(binary)&&fs.existsSync(binary));assert(reportPath&&!fs.existsSync(reportPath));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-provider-barrier-'));const token='SYNTHETIC_PROVIDER_KEY';
let client,firstArrived,heldResponse,requests=0,queuedReached=false,firstAuthorized=false,afterWithoutAuthorization=false;
const arrived=new Promise(resolve=>{firstArrived=resolve});
const server=http.createServer((req,res)=>{let body='';req.on('data',chunk=>{body+=chunk});req.on('end',()=>{
 const payload=JSON.parse(body);requests++;
 if(payload.model==='held-fixture'){firstAuthorized=req.headers.authorization===`Bearer ${token}`;heldResponse=res;firstArrived();}
 else if(payload.model==='queued-fixture'){queuedReached=true;res.writeHead(500);res.end();}
 else {afterWithoutAuthorization=req.headers.authorization===undefined;res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{content:'Synthetic response'},done:true}));}
});});
const deadline=async promise=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Synthetic fixture timed out')),10000)})]);}finally{clearTimeout(timer);}};
(async()=>{try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const endpoint=`http://127.0.0.1:${server.address().port}`;
 client=new RustSidecarClient({executablePath:binary,env:{...process.env,OLLAMA_API_KEY:'',OYVYO_OLLAMA_API_KEY:token,OYVYO_OLLAMA_CREDENTIAL_ORIGIN:endpoint,OYVYO_USER_DATA_DIR:root}});
 assert.equal((await client.start()).state,'ready');
 const first=client.planWithProvider('ollama','held-fixture',[{role:'user',content:'Synthetic first'}],{endpoint}).then(()=> 'resolved',error=>error.name);
 await deadline(arrived);assert.equal(firstAuthorized,true);
 const queued=client.planWithProvider('ollama','queued-fixture',[{role:'user',content:'Synthetic queued'}],{endpoint}).then(()=> 'resolved',error=>error.name);
 await new Promise(resolve=>setTimeout(resolve,100));client.suspendProviderRequests();
 assert.equal(await deadline(first),'ProviderCredentialsChangedError');assert.equal(await deadline(queued),'ProviderCredentialsChangedError');
 const count=requests;await assert.rejects(client.planWithProvider('ollama','blocked-fixture',[{role:'user',content:'Synthetic blocked'}],{endpoint}),/credentials are being refreshed/);
 await new Promise(resolve=>setTimeout(resolve,150));assert.equal(requests,count);assert.equal(queuedReached,false);
 assert.equal((await client.restartWithEnvironment({OYVYO_OLLAMA_API_KEY:undefined})).state,'ready');client.resumeProviderRequests();
 assert.equal(await client.planWithProvider('ollama','after-fixture',[{role:'user',content:'Synthetic after'}],{endpoint}),'Synthetic response');
 assert.equal(afterWithoutAuthorization,true);assert.equal(requests,2);
 const files=[__filename,'src/core/rust_sidecar_client.ts','src/main.ts','src/main/settings.ts',binary];
 const report={passed:true,actualSdkRustAndLoopback:true,syntheticProviderAndCredentials:true,realModel:false,browserUi:false,firstRequestReachedProvider:true,inFlightAndQueuedCancelled:true,queuedReachedProvider:false,newRequestsBlockedDuringRefresh:true,workerRestarted:true,oldCredentialAbsentAfterRestart:true,alreadySentDataCannotBeRecalled:true,sha256:Object.fromEntries(files.map(file=>[path.relative(process.cwd(),file),crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]))};
 fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report));
}catch(error){console.error(error);process.exitCode=1;}finally{await client?.stop();heldResponse?.destroy();server.closeAllConnections();if(server.listening)await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});}})();

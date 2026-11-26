/* Actual compiled SDK/sidecar readiness only, no task/model/browser/actions. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require(path.resolve('dist/core/rust_sidecar_client.js'));
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'current-candidate.json'))).compiledSha256;
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
(async()=>{
 assert(Object.entries(manifest).every(([p,h])=>sha(p)===h));
 const client=new RustSidecarClient({executablePath:path.resolve('target/release/oyvyo-agent')});
 try{
  const status=await client.start();assert.equal(status.state,'ready');
  assert(status.capabilities.includes('agent.typed-control-observation.v1'));
  assert(!status.capabilities.includes('agent.typed-effect-expectation.v1'));
  const receipt={scope:'actual compiled SDK and release hello; no typed receipt/task/browser/model/action acceptance',ready:true,typedCapabilityAdvertised:false,compiledSubjects:Object.keys(manifest).length,sidecarSha256:manifest['target/release/oyvyo-agent']};
  fs.writeFileSync(path.join(__dirname,'sdk-readiness.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
 }finally{await client.stop();}
 assert(Object.entries(manifest).every(([p,h])=>sha(p)===h));
})().catch(error=>{console.error(error);process.exitCode=1;});

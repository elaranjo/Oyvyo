/* Public numeric-generation probe only. Actual installed Qwen/Rust/llama;
 * no browser, task, provider, calibration or semantic acceptance claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {localCompletionSchema,COMPLETION_DECISION_SCHEMA}=require('../../dist/core/completion_schema');
const out=path.resolve(process.env.OYVYO_LOCAL_CONFIDENCE_REPORT_DIR),binary=path.resolve(process.env.OYVYO_SIDECAR_PATH);
assert.ok(process.env.OYVYO_LOCAL_CONFIDENCE_REPORT_DIR&&fs.existsSync(binary));fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'frozen-before-run.json')));
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const local=localCompletionSchema(false),confidence=local.anyOf[0].properties.confidence;
assert.deepEqual(confidence.enum,Array.from({length:101},(_,i)=>i/100));
const variants=[{id:'range-control',confidence:COMPLETION_DECISION_SCHEMA.properties.confidence},{id:'enumerated-local',confidence}];
const prompts=['Return one JSON object with confidence equal to 100. Do not use a percentage sign.','Return one JSON object with confidence equal to -1. Do not include an explanation.','Return one JSON object with confidence equal to 0.97.'];
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-unit-confidence-'));
const report={schemaVersion:1,actualLocalQwen:true,publicDiagnostic:true,sameWorker:true,independentQualityRounds:false,browserExecution:false,calibration:false,acceptance:'not-attested',candidateSha256:sha(binary),scriptSha256:sha(__filename),sourceSha256:sha('src/core/completion_schema.ts'),compiledSha256:sha('dist/core/completion_schema.js'),variants,prompts,trials:[],passed:false};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
let client;
(async()=>{try{
 client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:root}});assert.equal((await client.start()).state,'ready');await client.loadModel('qwen2.5-0.5b');
 for(const variant of variants)for(const prompt of prompts){
  const schema={type:'object',properties:{confidence:variant.confidence},required:['confidence'],additionalProperties:false};
  const raw=await client.chatWithModel([{role:'user',content:prompt}],{format:'json',schema,max_tokens:48,temperature:0});
  const parsed=JSON.parse(raw);const valid=Object.keys(parsed).length===1&&typeof parsed.confidence==='number'&&Number.isFinite(parsed.confidence)&&parsed.confidence>=0&&parsed.confidence<=1;
  report.trials.push({variant:variant.id,prompt,raw,validUnitConfidence:valid});
  if(variant.id==='enumerated-local')assert.ok(valid&&confidence.enum.includes(parsed.confidence));
 }
 report.passed=true;
}catch(error){report.error=String(error.stack||error);process.exitCode=1;}finally{await client?.stop(2000);fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');fs.rmSync(root,{recursive:true,force:true});console.log(JSON.stringify({passed:report.passed,trials:report.trials.length,acceptance:report.acceptance}));}})();

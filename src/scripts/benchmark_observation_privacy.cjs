// Local synthetic microbenchmark; does not measure a task, provider or UI.
const { AgentPrivateInputs } = require('../../dist/security/agent_private_input');
const { performance } = require('node:perf_hooks');
const os = require('node:os'), fs = require('node:fs'), crypto = require('node:crypto');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const summarize = values => { const sorted = values.sort((a,b)=>a-b); return { samples:sorted.length, p50Ms:sorted[Math.ceil(sorted.length*.5)-1], p95Ms:sorted[Math.ceil(sorted.length*.95)-1], minMs:sorted[0],maxMs:sorted.at(-1) }; };
const cases=[];
for(const secretCount of [0,1,10]) for(const unsafe of secretCount?[false,true]:[false]){
  const inputs=new AgentPrivateInputs({profileId:'p',tabId:'t',url:'https://example.test'}),secrets=[];
  for(let i=0;i<secretCount;i++){const value=`SYNTHETIC_PRIVATE_VALUE_${i}_9537`;secrets.push(value);inputs.sanitizeObservation({url:'https://example.test',title:'',text:'',fields:[{name:'apiToken',value}]});}
  const observation={profileId:'p',tabId:'t',generation:1,url:'https://example.test',title:'Public',pageText:(unsafe?secrets[0]:'Public text. ')+'Public text. '.repeat(2000),fields:[],nodes:Array.from({length:120},(_,i)=>({targetId:i,role:'link',name:`Public link ${i}`,interactionContext:{destination:`https://example.test/item/${i}`}}))};
  const durations={fullCopy:[],shortCircuit:[]};
  for(let i=0;i<70;i++) for(const kind of i%2?['shortCircuit','fullCopy']:['fullCopy','shortCircuit']){
    const started=performance.now(), result=kind==='fullCopy'?JSON.stringify(inputs.sanitize(observation))===JSON.stringify(observation):inputs.isSanitized(observation);
    const elapsed=performance.now()-started;if(result===unsafe)throw new Error('Fixture verdict mismatch');if(i>=10)durations[kind].push(elapsed);
  }
  cases.push({secretCount,unsafe,nodes:120,textUtf16:observation.pageText.length,fullCopy:summarize(durations.fullCopy),shortCircuit:summarize(durations.shortCircuit)});inputs.clear();
}
const report={schemaVersion:1,synthetic:true,scope:'One Node process, alternating order, 10 warmups and 60 measured calls per method; no browser, provider, task latency or memory peak.',platform:process.platform,arch:process.arch,node:process.version,cpu:os.cpus()[0]?.model,sourceSha256:hash('src/security/agent_private_input.ts'),compiledSha256:hash('dist/security/agent_private_input.js'),scriptSha256:hash(__filename),cases};
const output=JSON.stringify(report,null,2)+'\n';if(process.argv[2])fs.writeFileSync(process.argv[2],output,{flag:'wx'});else process.stdout.write(output);

/* Raw stdin protocol bypasses the SDK queue. Real Qwen/llama processing;
 * public synthetic messages, no browser/quality/performance acceptance. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const binary = process.env.OYVYO_SIDECAR_PATH; assert.ok(binary && fs.existsSync(binary));
assert.ok(['darwin','linux'].includes(process.platform));
const output = path.resolve(process.env.OYVYO_INBOX_REPORT_DIR || 'docs/evidence/complete-agent-architecture/native-inbox');
fs.mkdirSync(output, { recursive: true }); assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Use a fresh report directory');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), acceptance: 'not-attested', scriptSha256: hash(__filename), candidateSha256: hash(binary), rawProtocolBypassesSdk: true, actualQwenWorkers: true, publicSyntheticPrompts: true, noBrowserOrQualityClaim: true,
  frozenCriteria: { queuedData:32, queuedRejections:32, queuedControls:64, shutdownReserve:1, cancelBoundMs:5000, ordinaryFlood:64, fatalFlood:65, harnessBoundIsNotPerformanceBaseline:true }, trials: [], emergencyCleanup:0 };
fs.writeFileSync(path.join(output,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const save = () => fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');
const alive = pid => { try { process.kill(pid,0); return true; } catch { return false; } };
async function bound(pending, ms, label) { let timer; try { return await Promise.race([pending,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(`${label} exceeded harness bound`)),ms);})]); } finally {clearTimeout(timer);} }
const envelope = (id,type,payload) => JSON.stringify({protocol_version:2,request_id:id,type,...(payload?{payload}:{})})+'\n';
async function trial(fatal) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-inbox-'));
  const child=spawn(path.resolve(binary),[],{env:{...process.env,OYVYO_USER_DATA_DIR:root},stdio:['pipe','pipe','pipe']});
  const row={fatal};report.trials.push(row);child.stdin.on('error',error=>{row.stdinError=error.code;});const messages=[],waiters=new Map(),workers=[];let partial='',stderr='',processing;
  const exited=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
  child.stdout.on('data',bytes=>{partial+=bytes;let at;while((at=partial.indexOf('\n'))>=0){const message=JSON.parse(partial.slice(0,at));partial=partial.slice(at+1);messages.push(message);const done=waiters.get(message.request_id);if(done){waiters.delete(message.request_id);done(message);}}});
  child.stderr.on('data',bytes=>{stderr=(stderr+bytes).slice(-6000);if(processing&&/slot[^\n]*processing task/.test(stderr)){const done=processing;processing=null;stderr='';done();}});
  const request=(id,type,payload)=>{const pending=new Promise(resolve=>waiters.set(id,resolve));child.stdin.write(envelope(id,type,payload));return bound(pending,120000,`Native ${type}`);};
  try {
    const hello=await request('hello','hello',{supported_versions:[2]});assert.ok(hello.response.payload.capabilities.includes('ipc.bounded-admission.v1'));
    assert.equal((await request('load','model_load',{model_id:'qwen2.5-0.5b'})).response.type,'model_loaded');
    for(const line of execFileSync('ps',['-axo','pid=,ppid=,comm='],{encoding:'utf8'}).split('\n')){
      const match=line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);if(match&&Number(match[2])===child.pid&&path.basename(match[3])==='llama-server'){const pid=Number(match[1]);workers.push({pid,command:match[3],birth:execFileSync('ps',['-p',String(pid),'-o','lstart='],{encoding:'utf8'}).trim()});}
    }
    assert.equal(workers.length,1);stderr='';const started=new Promise(resolve=>processing=resolve);
    child.stdin.write(envelope('active','model_chat',{messages:[{role:'user',content:'Public cancellation fixture. Return an object with exactly 128 integer items equal to1.'}],format:'json',schema:{type:'object',properties:{items:{type:'array',items:{type:'integer',enum:[1]},minItems:128,maxItems:128}},required:['items'],additionalProperties:false},max_tokens:4096,temperature:0}));
    await bound(started,10000,'Real inference processing');assert.equal(messages.some(m=>m.request_id==='active'),false);row.processingObservedBeforeFlood=true;
    const at=Date.now();let batch='';for(let n=0;n<(fatal?65:64);n++)batch+=envelope(`queued-${n}`,'ping');
    if(!fatal)batch+=envelope('cancel','cancel',{target_request_id:'active'})+envelope('shutdown','shutdown');
    child.stdin.write(batch);
    const exit=await bound(exited,report.frozenCriteria.cancelBoundMs,'Saturated inbox exit');assert.deepEqual(exit,{code:0,signal:null});
    row.elapsedMs=Date.now()-at;row.exitCode=exit.code;
    assert.equal(messages.some(m=>m.response?.type==='model_output'),false);row.noModelOutputAccepted=true;
    if(fatal){
      assert.equal(messages.filter(m=>m.error?.code==='request_queue_overloaded').length,1);
      assert.equal(messages.some(m=>m.request_id?.startsWith('queued-')),false);
      row.overloadClosedAdmissionAndDiscardedQueuedRequests=true;
    }else{
      assert.equal(messages.filter(m=>m.response?.type==='pong').length,32);
      assert.equal(messages.filter(m=>m.error?.code==='request_queue_full').length,32);
      assert.equal(messages.find(m=>m.request_id==='active').response.type,'model_failed');
      assert.equal(messages.find(m=>m.request_id==='cancel').response.type,'cancel_accepted');
      assert.equal(messages.find(m=>m.request_id==='shutdown').response.type,'shutdown_accepted');
      for(const message of messages.filter(m=>m.error?.code==='request_queue_full')){assert.equal(message.events,undefined);assert.equal(message.task_acknowledgement,undefined);assert.equal(message.recovery_context,undefined);}
      row.queuedPongs=32;row.nonadmittedRequests=32;row.cancelAndShutdownReserved=true;row.rejectionsHaveNoAuthority=true;
    }
    assert.equal(workers.some(worker=>alive(worker.pid)),false);row.ownedWorkersExitedWithoutEmergencyCleanup=true;row.passed=true;save();
  } finally {
    processing=null;
    if(child.exitCode===null){child.stdin.end();child.kill('SIGTERM');report.emergencyCleanup++;await bound(exited,5000,'Emergency native cleanup').catch(()=>{});}
    for(const worker of workers)if(alive(worker.pid)){
      try{const birth=execFileSync('ps',['-p',String(worker.pid),'-o','lstart='],{encoding:'utf8'}).trim();const command=execFileSync('ps',['-p',String(worker.pid),'-o','comm='],{encoding:'utf8'}).trim();if(birth===worker.birth&&command===worker.command){process.kill(worker.pid,'SIGKILL');report.emergencyCleanup++;}}catch{}
    }
    fs.rmSync(root,{recursive:true,force:true});save();
  }
}
(async()=>{try{await trial(false);await trial(true);assert.equal(report.emergencyCleanup,0);report.completed=true;report.passed=true;save();console.log(JSON.stringify(report));}catch(error){report.passed=false;report.error=String(error.stack||error);save();console.error(error.message);process.exitCode=1;}})();

/* Actual exact-source input catalog through SDK/Rust/SQLite; no UI/browser/inference/action.
 * Reads typed templates without admission; restoration remains the previous objective-only contract. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client'),{AgentPrivateInputs}=require('../../dist/security/agent_private_input');
const out=process.env.OYVYO_RECOVERY_CATALOG_REPORT_DIR,binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(out&&binary);fs.mkdirSync(out,{recursive:true});
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const sourcePaths=['crates/oyvyo-core/src/runtime.rs','crates/oyvyo-core/src/operational_checkpoint.rs','crates/oyvyo-agent-sidecar/src/operational_task.rs','crates/oyvyo-agent-sidecar/src/operational_persistence.rs','src/core/rust_sidecar_client.ts','src/security/agent_private_input.ts','src/core/operational_recovery_inputs.ts','crates/oyvyo-agent-sidecar/src/operational_recovery_inputs.rs','crates/oyvyo-agent-sidecar/src/protocol.rs','crates/oyvyo-agent-sidecar/src/main.rs'];
const compiledPaths=['dist/core/rust_sidecar_client.js','dist/security/agent_private_input.js','dist/core/operational_recovery_inputs.js'];
const report={schemaVersion:1,scriptSha256:sha(__filename),binarySha256:sha(binary),sourceSha256:Object.fromEntries(sourcePaths.map(p=>[p,sha(p)])),compiledSha256:Object.fromEntries(compiledPaths.map(p=>[p,sha(p)])),actualSdkRustSqlite:true,fixtureRestoredReferences:true,actualModelsBrowserUi:false,readOnlyInputCatalog:true,generalFieldRestoration:false,acceptance:'not-attested',cases:[]};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-input-coverage-'));let client,inputs;
const read=file=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select revision,payload,checksum,previous_payload,previous_checksum from checkpoints where task_id=?',('recover',)).fetchone()\nassert hashlib.sha256(r[1].encode()).hexdigest()==r[2]\nif r[3] is not None: assert hashlib.sha256(r[3].encode()).hexdigest()==r[4]\nprint(json.dumps(r))",file],{encoding:'utf8'}));
(async()=>{try{
 for(const scenario of ['objective-only','additional-private-strategy','colliding-private-strategy','public-strategy','legacy-no-input-provenance']){
  const data=path.join(root,scenario),profileId='profile',scope={profileId,tabId:'tab',windowId:'window',url:'https://example.test'},secret='COVERAGE_OBJECTIVE_PRIVATE_851',other='COVERAGE_STRATEGY_PRIVATE_926',row={scenario};report.cases.push(row);
  const open=async()=>{client=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:data}});assert.equal((await client.start()).state,'ready');};
  const file=path.join(data,'profiles/profile/agent-operational.sqlite3');fs.mkdirSync(path.dirname(file),{recursive:true});await open();
  inputs=new AgentPrivateInputs(scope);const prepared=inputs.prepare(`Read public receipt senha="${secret}"`);
  await client.startTask('recover',prepared.instruction,false,profileId,scope.tabId,'direct_local_action',40,[],undefined,scope.windowId,{kind:'normal',profile_id:profileId});inputs.bindTask('recover');
  if(scenario==='additional-private-strategy')await client.setTaskStrategy('recover',inputs.prepare(`Preserve additional senha="${other}" before continuing`).instruction);
  if(scenario==='colliding-private-strategy')await client.setTaskStrategy('recover',inputs.prepare(`Read public receipt senha="${other}"`).instruction);
  if(scenario==='public-strategy')await client.setTaskStrategy('recover','Only inspect public receipts; never submit');
  await client.observeTask('recover',{profileId,tabId:scope.tabId,generation:1,url:scope.url,title:'Public',pageText:'Public receipt remains pending',fields:[],nodes:[]});
  assert.equal((await client.nextTaskAction('recover',{profileId,tabId:scope.tabId})).kind,'suspended');
  await client.writeTaskCheckpoint('recover',{kind:'normal',profile_id:profileId},inputs.checkpointMinimizer({taskId:'recover',...scope}),{isCurrent:()=>true});inputs.clear();await client.stop(1500);
  if(scenario==='legacy-no-input-provenance')execFileSync('python3',['-c',"import sqlite3,json,hashlib,sys\nc=sqlite3.connect(sys.argv[1])\nr=c.execute('select payload from checkpoints where task_id=?',('recover',)).fetchone()\nv=json.loads(r[0]);v.pop('input_requirements')\np=json.dumps(v,ensure_ascii=False,separators=(',',':'))\nc.execute('update checkpoints set payload=?,checksum=? where task_id=?',(p,hashlib.sha256(p.encode()).hexdigest(),'recover'));c.commit()",file]);
  await open();
  const entry=(await client.listOperationalRecovery(profileId)).entries[0],before=read(file);assert.ok(entry.needs_user_input&&entry.budget.planning_used>0);
  assert.ok(client.status.capabilities.includes('profile.operational-recovery-inputs.v1'));
  const fields=await client.getOperationalRecoveryInputs(profileId,entry);assert.deepEqual(read(file),before);assert.equal(await client.getTaskState('recover'),null);
  assert.equal(fields.selection.revision,entry.revision);assert.equal(fields.selection.record_sha256,entry.record_sha256);
  if(scenario==='legacy-no-input-provenance'){
   assert.equal(fields.availability,'legacy_coverage_unavailable');assert.deepEqual(fields.fields,[]);row.legacyExplicitlyUnavailable=true;row.unchangedHeadAndBackup=true;row.passed=true;await client.stop(1500);client=undefined;continue;
  }
  assert.equal(fields.availability,'available');assert.deepEqual(fields.fields.map(field=>field.id),['objective','strategy']);assert.equal(fields.fields[0].text,entry.objective);assert.equal(fields.fields[0].needs_user_input,true);
  assert.equal(fields.fields[1].needs_user_input,scenario!=='public-strategy');assert.ok(!JSON.stringify(fields).includes(secret)&&!JSON.stringify(fields).includes(other)&&!JSON.stringify(fields).includes('[private-input:'));
  for(const key of ['revision','objective_revision','record_sha256','task_id']){const stale={...entry,[key]:key.includes('revision')?99:'foreign'};await assert.rejects(()=>client.getOperationalRecoveryInputs(profileId,stale));assert.deepEqual(read(file),before);}
  await assert.rejects(()=>client.getOperationalRecoveryInputs('other',entry));assert.deepEqual(read(file),before);row.readOnlyBoundCatalog=true;row.exactFieldFlags=true;
  // No executor consumes these references. Restored opaque references are a fixture;
  // actual host/private-surface ownership is exercised by the separate Electron probes.
  const refs={objective:entry.objective.replaceAll('[redacted]',()=>`[private-input:v1:${crypto.randomBytes(16).toString('hex')}]`)},target={profile_id:profileId,tab_id:scope.tabId,window_id:scope.windowId};
  const attempt=client.createOperationalRecoveryAttempt(profileId,entry,target,false,refs);
  if(scenario==='colliding-private-strategy'){const state=JSON.parse(before[1]).state;assert.equal(state.objective.text,state.strategy.text);assert.equal(JSON.parse(before[1]).objective_input_coverage,false);row.sameRedactedTextDistinctPrivateSources=true;}
  if(scenario==='objective-only'||scenario==='public-strategy'){
   const receipt=await client.admitOperationalRecoveryAttempt(attempt);assert.equal(receipt.needs_user_input,false);assert.deepEqual(receipt.budget,entry.budget);assert.equal((await client.getTaskState('recover')).status,'Suspended');
   await client.abandonOperationalRecoveryAttempt(attempt);assert.equal(read(file)[0],before[0]+1);row.admittedCoveredInput=true;if(scenario==='public-strategy'){assert.equal(JSON.parse(before[1]).state.strategy.needs_user_input,false);assert.equal(JSON.parse(read(file)[1]).state.strategy.text,'Only inspect public receipts; never submit');row.publicStrategyPreserved=true;}
  }else{
   await assert.rejects(()=>client.admitOperationalRecoveryAttempt(attempt));assert.equal(await client.getTaskState('recover'),null);assert.deepEqual(read(file),before);
   const retired=await client.abandonOperationalRecoveryAttempt(attempt);assert.equal(retired.stage,'not_admitted');assert.deepEqual(read(file),before);row.refusedBeforeClaim=true;row.unchangedHeadAndBackup=true;

  }
  const after=read(file);assert.ok(!JSON.stringify(after).includes(secret)&&!JSON.stringify(after).includes(other)&&!JSON.stringify(after).includes('[private-input:'));assert.deepEqual(JSON.parse(after[1]).state.budget,entry.budget);
  inputs.clear();await client.stop(1500);await open();const offered=(await client.listOperationalRecovery(profileId)).entries[0];assert.ok(offered.needs_user_input&&!offered.active_owner);assert.deepEqual(offered.budget,entry.budget);row.restartRequiresInput=true;row.budgetPreserved=true;row.passed=true;
  await client.stop(1500);client=undefined;
 }
 report.passed=true;
}catch(error){report.passed=false;report.failure=String(error.message);process.exitCode=1;}finally{inputs?.clear();await client?.stop(1500).catch(()=>{});fs.rmSync(root,{recursive:true,force:true});fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,failure:report.failure,cases:report.cases.length,acceptance:'not-attested'}));}})();

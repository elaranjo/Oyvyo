/* Real native restart/admission/CAS token checks and independent SQLite reader.
 * Models and assessments are declared fixtures; no physical browser execution or product UI. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const http=require('node:http');
const server=http.createServer((request,response)=>{let body='';request.on('data',chunk=>body+=chunk);request.on('end',()=>{JSON.parse(body);response.setHeader('content-type','application/json');response.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify({action_type:'click',target_id:1,x:null,y:null,value:null,thought:'The public panel becomes visible after this action.',effect_dependency:'independent'})},done:true}));});});
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-finalization-'));let client;
const file=path.join(root,'profiles/profile/agent-operational.sqlite3');
const read=()=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select revision,payload,checksum from checkpoints where task_id=?',('recover',)).fetchone()\nassert hashlib.sha256(r[1].encode()).hexdigest()==r[2]\nprint(json.dumps({'revision':r[0],'payload':json.loads(r[1]),'sha256':r[2]}))",file],{encoding:'utf8'}));
const requests=[];const make=()=>{const c=new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});const send=c.request.bind(c);c.request=async(type,payload,...rest)=>{if(type==='agent_checkpoint')requests.push(structuredClone(payload));return send(type,payload,...rest);};return c;};
const complete=process.env.OYVYO_RECOVERY_FINALIZATION_COMPLETE==='true';
(async()=>{try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const planner={provider:'ollama',endpoint:`http://127.0.0.1:${server.address().port}`,model:'recovery-effect-fixture'};
 fs.mkdirSync(path.dirname(file),{recursive:true});client=make();assert.equal((await client.start()).state,'ready');
 const storage={kind:'normal',profile_id:'profile'},oldScope={profileId:'profile',tabId:'old-tab'};
 await client.startTask('recover','Inspect public results',false,'profile','old-tab','direct_local_action',40,[],undefined,'old-window',storage);
 await client.observeTask('recover',{...oldScope,generation:5,url:'https://example.test/',title:'Public',pageText:'Public panel closed. Open public panel',fields:[],nodes:[{targetId:1,nodeId:'public-panel',role:'button',name:'Open public panel',isActionable:true,boundingBox:{x:1,y:1,width:100,height:30,centerX:51,centerY:16}}]});
 const planned=await client.nextTaskAction('recover',oldScope,planner);assert.equal(planned.kind,'action');
 if(planned.permission==='ask')await client.resolveTaskActionPermission('recover',5,planned.action.actionId,true);
 assert.equal((await client.getTaskState('recover')).status,'Executing');
 await client.writeTaskCheckpoint('recover',storage,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
 const original=read();assert.ok(original.payload.state.budget.planning_used>0);
 await client.stop(1500);client=make();assert.equal((await client.start()).state,'ready');
 const entry=(await client.listOperationalRecovery('profile')).entries[0];assert.equal(entry.active_owner,false);
 const target={profile_id:'profile',tab_id:'fresh-tab',window_id:'fresh-window'};
 await assert.rejects(()=>client.admitOperationalRecovery('profile',{...entry,revision:entry.revision+1},target));
 await assert.rejects(()=>client.admitOperationalRecovery('profile',{...entry,budget:{...entry.budget,planning_used:0}},target));
 assert.equal(await client.getTaskState('recover'),null);assert.deepEqual(read(),original);
 await client.startTask('owner','Inspect public results',false,'profile','fresh-tab','direct_local_action',40,[],undefined,'fresh-window',storage);
 await assert.rejects(()=>client.admitOperationalRecovery('profile',entry,target));assert.deepEqual(read(),original);
 await client.cancelTask('owner');
 const receipt=await client.admitOperationalRecovery('profile',entry,target);
 assert.equal(receipt.claimed_revision,entry.revision+1);assert.equal(receipt.observation_floor,5);assert.deepEqual(receipt.budget,entry.budget);
 assert.deepEqual(client.taskStorageScopes.get('recover'),storage);assert.equal(client.taskContexts.get('recover').tab_id,'fresh-tab');assert.equal(client.taskContexts.get('recover').observation_generation,0);
 const claimed=read();assert.equal(claimed.revision,receipt.claimed_revision);assert.equal(claimed.sha256,receipt.claimed_sha256);assert.equal(claimed.payload.state.disposition,'suspended');
 assert.equal((await client.getTaskState('recover')).status,'Suspended');
 const retry=await client.admitOperationalRecovery('profile',entry,target);assert.deepEqual(retry,receipt);assert.deepEqual(read(),claimed);
 const scope={profileId:'profile',tabId:'fresh-tab'};
 await assert.rejects(()=>client.nextTaskAction('recover',scope),/dedicated fresh-observation reconciliation/);
 await assert.rejects(()=>client.observeTask('recover',{...scope,generation:6,url:'https://example.test/',title:'Public',pageText:'Public',fields:[],nodes:[]}),/dedicated fresh-observation reconciliation/);
 await assert.rejects(()=>client.writeTaskCheckpoint('recover',storage,text=>({text,needs_user_input:false}),{isCurrent:()=>true}));
 await assert.rejects(()=>client.startTask('stealer','Inspect public results',false,'profile','fresh-tab','direct_local_action',40,[],undefined,'fresh-window',storage));
 assert.deepEqual(read(),claimed);
 const fresh={...scope,generation:receipt.observation_floor+1,url:'https://example.test/current',title:'Fresh public',pageText:'RECOVERY_FRESH_DOM_SENTINEL public result',fields:[],nodes:[]};
 await assert.rejects(()=>client.observeRecoveredTask('recover','other-window',fresh));
 const observed=await client.observeRecoveredTask('recover','fresh-window',fresh);assert.equal(observed.generation,fresh.generation);assert.match(observed.observationFingerprint,/^[a-f0-9]{64}$/);
 assert.equal(client.taskContexts.get('recover').observation_generation,fresh.generation);assert.deepEqual(read(),claimed);assert.ok(!JSON.stringify(read()).includes('RECOVERY_FRESH_DOM_SENTINEL'));
 const context=await client.getRecoveryAssessmentContext('recover','fresh-window');assert.equal(context.historical_before_available,false);assert.equal(context.awaiting_historical_effect,true);
 const e=context.historical_expectation;assert.ok(e);assert.equal(e.action_id,planned.action.actionId);assert.equal(e.observation_generation,5);
 const oldWire={task_id:e.task_id,objective_revision:e.objective_revision,action_id:e.action_id,observation_generation:e.observation_generation,observation_fingerprint:e.observation_fingerprint,expected_effect:e.expected_effect,required_evidence:e.required_evidence};
 assert.equal(context.historical_expectation_sha256,crypto.createHash('sha256').update(JSON.stringify(oldWire)).digest('hex'));
 const effect={taskId:'recover',objectiveRevision:entry.objective_revision,actionId:e.action_id,beforeGeneration:e.observation_generation,afterGeneration:observed.generation,effect:'uncertain',impact:'requires_adaptation',
  evidence:[{generation:e.observation_generation,source:'page_observation',fingerprint:e.observation_fingerprint},{generation:observed.generation,source:'page_observation',fingerprint:observed.observationFingerprint}],assessor:'local_reasoning',uncertainty:'Original source absent; ação histórica não tem causa comprovada'};
 await assert.rejects(()=>client.assessRecoveredTaskEffect(context,{...effect,effect:'confirmed'}));
 const record=await client.assessRecoveredTaskEffect(context,effect);assert.equal(record.effect,'uncertain');assert.equal(record.state.status,'Suspended');assert.equal(record.state.last_action,null);assert.equal(client.taskContexts.get('recover').action_id,null);
 const effectWire={task_id:effect.taskId,objective_revision:effect.objectiveRevision,action_id:effect.actionId,before_generation:effect.beforeGeneration,after_generation:effect.afterGeneration,effect:effect.effect,impact:effect.impact,evidence:effect.evidence,assessor:effect.assessor,uncertainty:effect.uncertainty};
 assert.equal(record.assessmentSha256,crypto.createHash('sha256').update(JSON.stringify(effectWire)).digest('hex'));assert.deepEqual(await client.assessRecoveredTaskEffect(context,effect),record);
 await assert.rejects(()=>client.assessRecoveredTaskEffect(context,{...effect,impact:'nonblocking'}));assert.deepEqual(read(),claimed);
 assert.equal((await client.getRecoveryAssessmentContext('recover','fresh-window')).awaiting_historical_effect,true);
 await assert.rejects(()=>client.observeRecoveredTask('recover','fresh-window',fresh));
 const assessment={taskId:'recover',objectiveRevision:entry.objective_revision,generation:fresh.generation,observationFingerprint:observed.observationFingerprint,completed:false,status:'pending',
  assessor:'local_reasoning',evidence:[{generation:fresh.generation,source:'page_observation',fingerprint:observed.observationFingerprint}],quote:null,
  explanation:'Fixture independente: ação, “fonte” e \n nova linha',nextRequirement:{kind:'observation',missing_delivery:'FINALIZATION_SECRET historical effect not established',next_step:'Acquire independent evidence'}};
 const goal=await client.assessRecoveredTaskGoal('fresh-window',assessment);assert.equal(goal.status,'pending');assert.equal(goal.state.status,'Suspended');assert.equal(goal.state.active_url,'');assert.equal(goal.state.last_action,null);
 const wire={task_id:assessment.taskId,objective_revision:assessment.objectiveRevision,action_id:null,generation:assessment.generation,observation_fingerprint:assessment.observationFingerprint,completed:false,status:'pending',reconciliation_version:1,next_requirement:assessment.nextRequirement,assessor:assessment.assessor,evidence:assessment.evidence,quote:null,explanation:assessment.explanation};
 assert.equal(goal.assessmentSha256,crypto.createHash('sha256').update(JSON.stringify(wire)).digest('hex'));
 assert.deepEqual(await client.assessRecoveredTaskGoal('fresh-window',assessment),goal);assert.deepEqual(read(),claimed);
 await assert.rejects(()=>client.assessRecoveredTaskGoal('fresh-window',{...assessment,explanation:'Changed decision without new evidence'}));
 await assert.rejects(()=>client.nextTaskAction('recover',scope),/dedicated fresh-observation reconciliation/);
 const newer=await client.observeRecoveredTask('recover','fresh-window',{...fresh,generation:fresh.generation+1});
 await assert.rejects(()=>client.assessRecoveredTaskEffect(context,effect));
 const nextContext=await client.getRecoveryAssessmentContext('recover','fresh-window');
 const latestEffect=await client.assessRecoveredTaskEffect(nextContext,{...effect,afterGeneration:newer.generation,evidence:[effect.evidence[0],{generation:newer.generation,source:'page_observation',fingerprint:newer.observationFingerprint}]});

 await assert.rejects(()=>client.assessRecoveredTaskGoal('fresh-window',assessment));
 const latestGoal=await client.assessRecoveredTaskGoal('fresh-window',{...assessment,...(complete?{completed:true,status:'complete',quote:fresh.pageText,nextRequirement:null}:{}),generation:newer.generation,observationFingerprint:newer.observationFingerprint,evidence:[{generation:newer.generation,source:'page_observation',fingerprint:newer.observationFingerprint}]});assert.deepEqual(read(),claimed);

 const finalized=await client.finalizeOperationalRecovery('recover','fresh-window',latestGoal,latestEffect.assessmentSha256,value=>({text:value.replace(/FINALIZATION_SECRET/g,'[redacted]'),needs_user_input:false}),{isCurrent:()=>true});
 assert.equal(finalized.state.status,complete?'Completed':'Planning');assert.equal(finalized.state.step_count,entry.budget.action_used);assert.equal(finalized.state.last_action,null);assert.equal(finalized.receipt.revision,receipt.claimed_revision+1);
 const finalRecord=read();assert.equal(finalRecord.revision,finalized.receipt.revision);assert.equal(finalRecord.sha256,finalized.receipt.record_sha256);assert.equal(finalRecord.payload.state.disposition,'suspended');assert.equal(finalRecord.payload.state.stage,'goal_assessed');
 assert.deepEqual(finalRecord.payload.state.budget,entry.budget);assert.equal(finalRecord.payload.state.last_delivery,complete?'complete':'pending');assert.equal(finalRecord.payload.history.requires_independent_recovery,true);
 assert.ok(!JSON.stringify(finalRecord).includes('FINALIZATION_SECRET'));assert.ok(!JSON.stringify(finalRecord).includes('RECOVERY_FRESH_DOM_SENTINEL'));assert.ok(JSON.stringify(finalRecord).includes('operational_recovery_effect_uncertain'));
 assert.equal(client.recoveryAdmissions.has('recover'),false);assert.equal(client.recoveryFinalizationReceipts.has('recover'),true);assert.equal(client.getTaskRecoveryContext('recover').requires_independent_recovery,false);
 const commit=requests.filter(r=>r.recovery&&r.checkpoint.phase==='commit').at(-1);assert.ok(commit);const exact=await client.request('agent_checkpoint',structuredClone(commit));assert.equal(exact.type,'agent_recovery_finalization');assert.deepEqual(read(),finalRecord);
 const changed=structuredClone(commit);changed.checkpoint.texts[0].text+=' changed';assert.equal((await client.request('agent_checkpoint',changed)).type,'agent_rejected');assert.deepEqual(read(),finalRecord);
 if(!complete){const next=await client.nextTaskAction('recover',scope);assert.equal(next.kind,'suspended');const advanced=read();assert.ok(advanced.payload.state.budget.planning_used>entry.budget.planning_used);assert.equal(advanced.payload.state.budget.action_used,entry.budget.action_used);assert.equal((await client.request('agent_checkpoint',structuredClone(commit))).type,'agent_rejected');assert.deepEqual(read(),advanced);}
 await client.cancelTask('recover');assert.equal(read().payload.state.disposition,'cancelled');await client.stop(1500);client=make();assert.equal((await client.start()).state,'ready');assert.equal((await client.listOperationalRecovery('profile')).entries.length,0);
 const report={passed:true,variant:complete?'complete':'pending',actualProcessRestart:true,realSdkRustHttpSqlite:true,independentPythonReadback:true,declaredPlannerApprovalAssessmentFixtures:true,authorizedSourceWithoutBrowserDispatch:true,
  twoPhaseMinimizationBeforeDurableCommit:true,knownReconciliationSecretAbsentFromJournal:true,freshDomTextAbsentFromJournal:true,liveStatusAndDurableReadbackMatch:true,liveStatus:finalized.state.status,durableDisposition:'suspended',
  uncertainHistoricalEffectRetiredWithoutReplay:true,noOldCommandOrApprovalInstalled:true,actionAndPlanningBudgetPreserved:true,exactCommitRetryWithoutNewRevision:true,changedCommitRetryRefused:true,phaseChangeInvalidatesRetry:!complete,resumedPlanningDurablyCharged:!complete,
  cancelledRecordNotOfferedAfterRestart:true,modelInference:false,browserExecution:false,actualElectronContextValidation:false,productRestore:false,renderedUi:false,signedInstalledPackage:false,acceptance:'not-attested',candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex')};
 if(process.env.OYVYO_RECOVERY_FINALIZATION_REPORT)fs.writeFileSync(process.env.OYVYO_RECOVERY_FINALIZATION_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await client?.stop(1500);await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});

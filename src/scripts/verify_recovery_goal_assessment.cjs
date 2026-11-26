/* Real native restart/admission/CAS token checks and independent SQLite reader.
 * Local models remain unloaded; no browser command, reconciliation or product UI. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=process.env.OYVYO_SIDECAR_PATH;assert.ok(binary&&fs.existsSync(binary));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-goal-'));let client;
const file=path.join(root,'profiles/profile/agent-operational.sqlite3');
const read=()=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select revision,payload,checksum from checkpoints where task_id=?',('recover',)).fetchone()\nassert hashlib.sha256(r[1].encode()).hexdigest()==r[2]\nprint(json.dumps({'revision':r[0],'payload':json.loads(r[1]),'sha256':r[2]}))",file],{encoding:'utf8'}));
const make=()=>new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:root}});
(async()=>{try{
 fs.mkdirSync(path.dirname(file),{recursive:true});client=make();assert.equal((await client.start()).state,'ready');
 const storage={kind:'normal',profile_id:'profile'},oldScope={profileId:'profile',tabId:'old-tab'};
 await client.startTask('recover','Inspect public results',false,'profile','old-tab','direct_local_action',40,[],undefined,'old-window',storage);
 await client.observeTask('recover',{...oldScope,generation:5,url:'https://example.test/',title:'Public',pageText:'Public results',fields:[],nodes:[]});
 const unavailable=await client.nextTaskAction('recover',oldScope);assert.equal(unavailable.kind,'suspended');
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
 await assert.rejects(()=>client.observeRecoveredTask('recover','fresh-window',fresh));
 const assessment={taskId:'recover',objectiveRevision:entry.objective_revision,generation:fresh.generation,observationFingerprint:observed.observationFingerprint,completed:false,status:'pending',
  assessor:'local_reasoning',evidence:[{generation:fresh.generation,source:'page_observation',fingerprint:observed.observationFingerprint}],quote:null,
  explanation:'Fixture independente: ação, “fonte” e \n nova linha',nextRequirement:{kind:'observation',missing_delivery:'Historical effect not established',next_step:'Acquire independent evidence'}};
 const goal=await client.assessRecoveredTaskGoal('fresh-window',assessment);assert.equal(goal.status,'pending');assert.equal(goal.state.status,'Suspended');assert.equal(goal.state.active_url,'');assert.equal(goal.state.last_action,null);
 const wire={task_id:assessment.taskId,objective_revision:assessment.objectiveRevision,action_id:null,generation:assessment.generation,observation_fingerprint:assessment.observationFingerprint,completed:false,status:'pending',reconciliation_version:1,next_requirement:assessment.nextRequirement,assessor:assessment.assessor,evidence:assessment.evidence,quote:null,explanation:assessment.explanation};
 assert.equal(goal.assessmentSha256,crypto.createHash('sha256').update(JSON.stringify(wire)).digest('hex'));
 assert.deepEqual(await client.assessRecoveredTaskGoal('fresh-window',assessment),goal);assert.deepEqual(read(),claimed);
 await assert.rejects(()=>client.assessRecoveredTaskGoal('fresh-window',{...assessment,explanation:'Changed decision without new evidence'}));
 await assert.rejects(()=>client.nextTaskAction('recover',scope),/dedicated fresh-observation reconciliation/);
 const newer=await client.observeRecoveredTask('recover','fresh-window',{...fresh,generation:fresh.generation+1});
 await assert.rejects(()=>client.assessRecoveredTaskGoal('fresh-window',assessment));
 await client.assessRecoveredTaskGoal('fresh-window',{...assessment,generation:newer.generation,observationFingerprint:newer.observationFingerprint,evidence:[{generation:newer.generation,source:'page_observation',fingerprint:newer.observationFingerprint}]});assert.deepEqual(read(),claimed);

 await assert.rejects(()=>client.admitOperationalRecovery('profile',entry,target));
 await assert.rejects(()=>client.nextTaskAction('recover',scope),/dedicated fresh-observation reconciliation/);
 // An independent writer changes only the CAS revision after the fresh observation.
 execFileSync('python3',['-c',"import sqlite3,sys\nc=sqlite3.connect(sys.argv[1])\nc.execute('update checkpoints set revision=revision+1 where task_id=?',('recover',))\nc.commit()",file]);
 await assert.rejects(()=>client.observeRecoveredTask('recover','fresh-window',{...fresh,generation:newer.generation+1}),/current claim/);
 assert.equal(client.taskContexts.get('recover').observation_generation,newer.generation);
 await assert.rejects(()=>client.assessRecoveredTaskGoal('fresh-window',{...assessment,generation:newer.generation,observationFingerprint:newer.observationFingerprint,evidence:[{generation:newer.generation,source:'page_observation',fingerprint:newer.observationFingerprint}]}));
 const state=await client.getTaskState('recover');assert.equal(state.step_count,entry.budget.action_used);assert.equal(state.active_url,'');assert.equal(state.last_action,null);
 await client.cancelTask('recover');assert.equal(read().payload.state.disposition,'cancelled');
 await client.stop(1500);client=make();assert.equal((await client.start()).state,'ready');assert.equal((await client.listOperationalRecovery('profile')).entries.length,0);
 const report={passed:true,realSdkRustSqlite:true,independentPythonReadback:true,actualProcessRestart:true,unloadedLocalPlanningAttempted:true,nonzeroPlanningUsagePreserved:true,staleTokenAndBudgetRefusedWithoutClaim:true,ownedDestinationRefused:true,
   claimAndSuspendedInstallationAcknowledged:true,claimRevisionAndDigestVerified:true,exactRetryMetadataOnly:true,requestedDestinationAckAndStorageBound:true,freshScopeHasNoCurrentActionOrUrl:true,
   ordinaryPlanObservationCheckpointAndStealingBlocked:true,cancelledRecoveryNotOfferedAfterRestart:true,modelInference:false,browserExecution:false,productRestore:false,renderedUi:false,
   freshObservationReconciliationImplemented:false,transientGoalAssessmentBoundToCurrentObservation:true,canonicalTypedAssessmentDigestMatchesRust:true,conflictingDuplicateRefused:true,newObservationInvalidatesPriorAssessment:true,goalAssessmentDoesNotResumeOrPersistRawText:true,freshObservationAcceptedWhileSuspended:true,staleGenerationAndChangedClaimRefused:true,operationalCheckpointUnchangedByFreshDom:true,knownFreshDomTextAbsentFromCheckpoint:true,admissionRetryRefusedAfterObservationPhase:true,freshObservationDoesNotResumeExecution:true,candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),acceptance:'not-attested'};
 if(process.env.OYVYO_RECOVERY_GOAL_REPORT)fs.writeFileSync(process.env.OYVYO_RECOVERY_GOAL_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await client?.stop(1500);fs.rmSync(root,{recursive:true,force:true});}})().catch(error=>{console.error(error);process.exitCode=1;});

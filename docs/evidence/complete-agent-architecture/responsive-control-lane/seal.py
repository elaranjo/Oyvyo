from pathlib import Path
import json,hashlib,re,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture')
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for c in iter(lambda:f.read(1024*1024),b''):h.update(c)
 return h.hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=r.parent/'runtime-staging-transaction/validation.json';old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
changed=['crates/oyvyo-agent-sidecar/src/main.rs','crates/oyvyo-agent-sidecar/src/ipc_inbox.rs','src/scripts/verify_native_inbox.cjs','src/scripts/smoke_packaged_agent_runtime.cjs']+[str(b/f)for f in ['tasks.md','proposal.md','design.md','implementation-evidence.md','traceability.md','baseline-audit.json']]
for p in changed:
 if p in old['sourceSha256']:assert sha(r/'before'/p)==old['sourceSha256'][p],p
for p,h in old['sourceSha256'].items():
 if p not in changed:assert sha(p)==h,p
for p,h in old['compiledSha256'].items():
 if p!='target/release/oyvyo-agent':assert sha(p)==h,p
for directory,files in read(r.parent/'runtime-staging-transaction/active-resources-before.json').items():
 for name,h in files.items():assert sha(Path(directory)/name)==h,name
assert sha(read(r/'paths.json')['previousBinary'])==old['candidateSha256']
candidate=sha('target/release/oyvyo-agent');assert candidate!=old['candidateSha256']
base=read(r/'native-before-2/results.json');native=read(r/'native-final/results.json')
assert base['passed']and base['baseline']and base['candidateSha256']==old['candidateSha256']and base['trials'][0]['controlsBlockedBeforeCancel']and base['emergencyCleanup']==0
assert native['passed']and native['candidateSha256']==candidate and native['emergencyCleanup']==0 and len(native['trials'])==7
for row in native['trials']:
 assert row['passed']and row['actualOperationPendingBeforeControls']and row['workersRetired']and row['temporaryProfileRemoved']
 if row['kind']=='broken-output':assert row['exit']=={'code':1,'signal':None}
 else:assert row['pureControlsBeforeActiveAndOrderedReply']and row['cancelledWithoutOutput']and row['exit']=={'code':0,'signal':None}
assert not read(r/'native-before/results.json')['passed']and read(r/'initial-harness-cleanup.json')['workerAbsent']
receipts=read(r/'rounds-final-receipts.json');assert len(receipts)==3
for i,row in enumerate(receipts,1):
 d=read(r/f'native-packaged-final-{i}/results.json')
 assert row['passed']and row['exitCode']==0 and row['mainExitCode']==0 and row['componentExitCode']==0 and row['temporaryRootRemoved']
 assert d['mainOwnedQwenInference']and d['visibleChat']and d['showuiPoint']and d['layaDecision']['answers']['status']['choice']=='ready'
 assert abs(d['layaDecision']['answers']['status']['probabilities']['ready']-.8081)<.0002 and abs(d['layaDecision']['answers']['obstacle']['probabilities']['none']-.6471)<.0002
 assert not d.get('forcedAppCleanup')and not d['ownProcessesRemaining']and d['frozenResourcesAndSourceWeightsUnchanged']
 assert d['resourceSha256']['bin/oyvyo-agent']==candidate
 assert (r/f'native-packaged-final-{i}/main-chat.png').is_file()
assert read(r/'bundle-before.json')['inventory']==read(r/'bundle-after.json')['inventory']
modules=read(r/'packaged-modules.json');assert set(modules)==set(old['compiledSha256'])
assert modules=={p:sha(p)for p in modules}
assert len(modules)==80
assert 'ENOSPC'in(r/'packaged-1.log').read_text()and not(r/'packaged-1/frozen-before-run.json').exists()
failed=read(r/'native-packaged-1/results.json');assert not failed['passed']and failed['componentLayaStatus']['state']=='loading'and failed['mainOwnedQwenInference']and failed['showuiPoint']
cleanup=read(r/'disk-cleanup.json');assert cleanup['freeAfter']>cleanup['freeBefore']and all(x['removed']and x['noOpenHandles']for x in cleanup['paths'])
assert '580'in(r/'checks-summary.json').read_text()
log=(r/'rust-final.log').read_text();assert '462 passed; 0 failed; 9 ignored'in log and '118 passed; 0 failed; 0 ignored'in log
log=(r/'typescript-final.log').read_text();assert re.search(r'Test Files\s+227 passed',log)and re.search(r'Tests\s+4323 passed',log)
for f in ['lint.log','syntax.log','diff.log']:assert not(r/f).read_text().strip(),f
assert 'tsc --noEmit'in(r/'typecheck.log').read_text()and 'error TS'not in(r/'typecheck.log').read_text()
assert 'is valid'in(r/'openspec.log').read_text()and 'not-attested'in(r/'audit.log').read_text()
assert 'Packaged resources verified'in(r/'packaged-resources.log').read_text()
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
a=read(b/'baseline-audit.json');assert a['counts']=={'implemented':18,'partial':32,'unproved':13}
t=(b/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',t,re.M))==32 and re.search(r'^- \[ \] 4\.7 ',t,re.M)and re.search(r'^- \[ \] 10\.8 ',t,re.M)
inbox=read(r/'native-inbox/results.json');assert inbox['passed']and inbox['candidateSha256']==candidate and inbox['emergencyCleanup']==0 and len(inbox['trials'])==2
assert inbox['trials'][0]['queuedStateNotFound']==32 and inbox['trials'][0]['nonadmittedRequests']==32
assert inbox['trials'][1]['overloadClosedAdmissionAndDiscardedQueuedRequests']
assert 'Native sidecar handshake, ping, and graceful shutdown passed.'in(r/'protocol-smoke.log').read_text()
new=['crates/oyvyo-agent-sidecar/src/ipc_outbox.rs','src/scripts/verify_responsive_controls.cjs',str(b/'responsive-control-lane-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
'scope':'4.7/10.8 partial: native pure control responses bypass a slow ordered actor; bounded output with backpressure, cancellation and same-candidate macOS unsigned package regressions.',
'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
'checks':{'typescript':{'passed':4323,'files':227,'fresh':True},'rust':{'passed':580,'ignored':9,'newCases':9,'fresh':True},'typecheck':'passed','lint':{'scope':'three changed native probe scripts','errors':0,'warnings':0},'syntax':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed',
'nativeControls':{'baselineBlockedBeforeCancellation':True,'coldShowuiRounds':3,'qwenInferenceRounds':3,'allPureRepliesBeforeActiveAndOrderedReply':True,'brokenStdoutExit1WorkerRetired':True,'positiveEmergencyCleanup':0,'initialProbeFailurePreserved':True,'initialOwnedOrphanManuallyRetired':True,'deadlineIsHarnessBoundNotPerformanceBudget':True},
'boundedInboxRegression':{'realQwenProcesses':2,'orderedAdmitted':32,'nonadmittedRejected':32,'fatal65ClosesAdmission':True,'emergencyCleanup':0},
'macosPackage':{'rounds':3,'sameCandidate':True,'mainTextAndVisibleChat':True,'componentQwenShowuiOnnx':True,'entireBundleUnchanged':True,'compiledModules':80,'exit0MainAndComponent':True,'seededVerifiedInstalledWeights':True,'unsigned':True,'cleanOs':False,'mainVisualTask':False,'initialFixtureENOSPCPreserved':True}},
'candidateSha256':candidate,'compiledSha256':modules,'sourceSha256':{p:sha(p)for p in list(old['sourceSha256'])+new},
'limitations':['32/55 complete,23open,18/32/13;124scenarios/63criteria;not-attested.No full task promoted.',
'Only ping/get_status/heuristic classification bypass the ordered actor. Task operations/storage/effective model readiness and additional native work can still wait. No cached readiness substituted for live integrity/process checks.',
'Output slot/encoded-byte/frame bounds are defensive, not calibrated RSS/CPU/GPU/latency budgets. Reader controls do not block on output admission; actor applies backpressure. A peer not reading stdout may block the OS writer; no response-through-blocked-pipe or universal I/O preemption guarantee.',
'First probe failed with a larger input and its original cause was overwritten by cleanup timeout. Manual retirement of its identified orphan is preserved as failure, not positive lifecycle evidence. Initial package setup failed ENOSPC before app launch; only own failed fixture and regenerable incremental cache removed, then three successful rounds.',
'Native prompts are public synthetic mechanism fixtures, not browser task/semantic quality acceptance. Prior known Qwen quality and intervention counterexamples remain unresolved.',
'Package tests prove main text/UI and separate component visual/ONNX paths, with installed-weight seed and restricted PATH. No signing/notarization, clean install/upgrade/rollback, main-owned visual-task or Windows/Linux native acceptance. No unavailable multimodal provider substituted.',
'No model replacement/download, account/cloud writes, signing/publication, physical close enablement or commit. Historical evidence preserved; changed binary requires its own proofs.'],
'evidenceSha256':{str(p):sha(p)for p in r.rglob('*')if p.is_file()and p.name!='validation.json'}}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'candidateSha256':candidate,'progress':v['progress'],'checks':v['checks']},indent=2))
